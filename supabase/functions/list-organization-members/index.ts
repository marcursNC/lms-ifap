import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsForRequest } from '../_shared/cors.ts'

function keyFromSet(name: string) {
  try {
    const keys = JSON.parse(Deno.env.get(name) || '{}')
    return keys.default || Object.values(keys)[0] || null
  } catch {
    return null
  }
}

function json(body: unknown, status = 200, headers = new Headers()) {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(body), { status, headers: responseHeaders })
}

Deno.serve(async (request: Request) => {
  const cors = corsForRequest(request)
  const reply = (body: unknown, status = 200) => json(body, status, cors.headers)
  if (!cors.allowed) return reply({ error: 'Origine non autorisée.' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors.headers })
  if (request.method !== 'POST') return reply({ error: 'Méthode non autorisée.' }, 405)

  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentification requise.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
    || keyFromSet('SUPABASE_PUBLISHABLE_KEYS')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    || Deno.env.get('SUPABASE_SECRET_KEY')
    || keyFromSet('SUPABASE_SECRET_KEYS')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return reply({ error: 'Configuration serveur incomplète.' }, 500)
  }

  let payload: { organization_id?: string }
  try {
    payload = await request.json()
  } catch {
    return reply({ error: 'Corps JSON invalide.' }, 400)
  }

  const organizationId = payload.organization_id?.trim()
  if (!organizationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    return reply({ error: 'Identifiant d’organisation invalide.' }, 400)
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: callerData, error: callerError } = await callerClient.auth.getUser(token)
  if (callerError || !callerData.user) return reply({ error: 'Session invalide ou expirée.' }, 401)

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: callerMemberships, error: callerMembershipError } = await admin
    .from('organization_members')
    .select('organization_id,role,is_active')
    .eq('user_id', callerData.user.id)
    .eq('is_active', true)

  if (callerMembershipError) return reply({ error: 'Impossible de vérifier vos droits.' }, 500)
  const isPlatformAdmin = (callerMemberships || []).some((m: any) => m.role === 'platform_admin')
  const isOrgAdmin = (callerMemberships || []).some((m: any) =>
    m.organization_id === organizationId && m.role === 'org_admin'
  )
  if (!isPlatformAdmin && !isOrgAdmin) {
    return reply({ error: 'Vous ne pouvez consulter que les membres de votre propre employeur.' }, 403)
  }

  const { data: site, error: siteError } = await admin
    .from('organization_sites')
    .select('is_active')
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (siteError) return reply({ error: 'Impossible de vérifier l’espace employeur.' }, 500)
  if (!site || !site.is_active) return reply({ error: 'Espace employeur introuvable ou inactif.' }, 404)

  const { data: members, error: membersError } = await admin
    .from('organization_members')
    .select('id,user_id,role,is_active')
    .eq('organization_id', organizationId)
    .order('role')
  if (membersError) return reply({ error: 'Impossible de charger les membres de cet employeur.' }, 500)

  const userIds = (members || []).map((member: any) => member.user_id)
  const profilesByUser = new Map<string, any>()
  if (userIds.length) {
    const { data: profiles, error: profileError } = await admin
      .from('learners')
      .select('user_id,first_name,last_name,email')
      .eq('organization_id', organizationId)
      .is('ended_on', null)
      .in('user_id', userIds)
    if (profileError) return reply({ error: 'Impossible de charger les fiches apprenants.' }, 500)
    for (const profile of profiles || []) profilesByUser.set(profile.user_id, profile)
  }

  const emailsByUser = new Map<string, string | null>()
  for (let offset = 0; offset < userIds.length; offset += 10) {
    const batch = userIds.slice(offset, offset + 10)
    await Promise.all(batch.map(async (userId: string) => {
      const { data, error } = await admin.auth.admin.getUserById(userId)
      emailsByUser.set(userId, error ? null : data.user?.email || null)
    }))
  }

  return reply({
    members: (members || []).map((member: any) => {
      const profile = profilesByUser.get(member.user_id)
      return {
        ...member,
        email: emailsByUser.get(member.user_id) || profile?.email || null,
        first_name: profile?.first_name || null,
        last_name: profile?.last_name || null,
      }
    }),
  })
})
