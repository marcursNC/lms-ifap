import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsForRequest } from '../_shared/cors.ts'

function defaultKeySet(name: string) {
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

function isExistingEmail(error: { code?: string; message?: string } | null) {
  if (!error) return false
  return error.code === 'email_exists'
    || /already (been )?(registered|exists)|email.*already/i.test(error.message || '')
}

async function findUserByEmail(admin: any, email: string) {
  // Auth Admin API does not expose a direct email lookup. Paginate only on the
  // uncommon path where inviteUserByEmail reports that the account already exists.
  for (let page = 1; page <= 200; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    const match = data.users.find((user: { email?: string }) => user.email?.toLowerCase() === email)
    if (match) return match
    if (data.users.length < 100) return null
  }
  throw new Error('Recherche du compte interrompue après 20 000 utilisateurs. Contactez l’administration technique.')
}

Deno.serve(async (request: Request) => {
  const cors = corsForRequest(request)
  const reply = (body: unknown, status = 200) => json(body, status, cors.headers)
  if (!cors.allowed) return reply({ error: 'Origine non autorisée.' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors.headers })
  if (request.method !== 'POST') return reply({ error: 'Méthode non autorisée.' }, 405)

  const authorization = request.headers.get('Authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentification requise.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || defaultKeySet('SUPABASE_PUBLISHABLE_KEYS')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || defaultKeySet('SUPABASE_SECRET_KEYS')
  const publicAppUrl = Deno.env.get('LMS_PUBLIC_URL')

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !publicAppUrl) {
    return reply({ error: 'Configuration serveur incomplète (SUPABASE_URL, publishable/anon key, secret/service-role key, LMS_PUBLIC_URL).' }, 500)
  }

  let appUrl: URL
  try {
    appUrl = new URL(publicAppUrl)
    if (appUrl.protocol !== 'https:' && appUrl.hostname !== 'localhost') throw new Error('HTTPS requis')
    if (appUrl.pathname !== '/' || appUrl.search || appUrl.hash) throw new Error('LMS_PUBLIC_URL doit être une origine sans chemin')
  } catch {
    return reply({ error: 'LMS_PUBLIC_URL doit être une URL HTTPS valide, sans chemin.' }, 500)
  }

  let payload: { organization_id?: string; email?: string }
  try {
    payload = await request.json()
  } catch {
    return reply({ error: 'Corps JSON invalide.' }, 400)
  }

  const organizationId = payload.organization_id?.trim()
  const email = payload.email?.trim().toLowerCase()
  if (!organizationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    return reply({ error: 'Identifiant d’organisation invalide.' }, 400)
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply({ error: 'Adresse email invalide.' }, 400)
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

  const { data: platformMembership, error: platformError } = await admin
    .from('organization_members')
    .select('id')
    .eq('user_id', callerData.user.id)
    .eq('role', 'platform_admin')
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  if (platformError) return reply({ error: 'Impossible de vérifier les droits de plateforme.' }, 500)
  if (!platformMembership) return reply({ error: 'Opération réservée à l’administration centrale IFAP.' }, 403)

  const { data: site, error: siteError } = await admin
    .from('organization_sites')
    .select('organization_id,slug,is_active,initial_admin_assigned_at')
    .eq('organization_id', organizationId)
    .maybeSingle()

  if (siteError) return reply({ error: 'Impossible de vérifier l’espace employeur.' }, 500)
  if (!site || !site.is_active) return reply({ error: 'Espace employeur introuvable ou inactif.' }, 404)
  if (site.initial_admin_assigned_at) return reply({ error: 'Un administrateur initial a déjà été désigné pour cet espace.' }, 409)

  const { data: existingAdmins, error: adminsError } = await admin
    .from('organization_members')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('role', 'org_admin')
    .limit(1)

  if (adminsError) return reply({ error: 'Impossible de vérifier les administrateurs existants.' }, 500)
  if (existingAdmins?.length) return reply({ error: 'Cet espace possède déjà un administrateur. Utilisez la gestion des membres.' }, 409)

  const redirectTo = new URL(`/espace/${site.slug}/auth/callback`, appUrl.origin)
  redirectTo.searchParams.set('next', '/')

  let invitedUser: { id: string; email?: string; email_confirmed_at?: string | null } | null = null
  let createdByInvitation = false
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: redirectTo.toString(),
  })

  if (!inviteError && inviteData.user) {
    invitedUser = inviteData.user
    createdByInvitation = true
  } else if (isExistingEmail(inviteError)) {
    try {
      invitedUser = await findUserByEmail(admin, email)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return reply({ error: message || 'Impossible de retrouver le compte existant.' }, 500)
    }
    if (!invitedUser) return reply({ error: 'Cette adresse existe déjà dans Auth, mais le compte est introuvable via la pagination. Contactez l’administration technique.' }, 409)
  } else {
    return reply({ error: inviteError?.message || 'L’invitation email a échoué.' }, 400)
  }

  if (!invitedUser) return reply({ error: 'Le compte Auth n’a pas pu être déterminé.' }, 500)

  let verificationSent = false
  if (!createdByInvitation && !invitedUser.email_confirmed_at) {
    const { error: resendError } = await admin.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: redirectTo.toString() },
    })
    if (resendError) return reply({ error: `Le compte existe mais le mail de confirmation n’a pas pu être renvoyé : ${resendError.message}` }, 400)
    verificationSent = true
  }

  const { error: assignError } = await admin.rpc('assign_initial_organization_admin', {
    p_organization_id: organizationId,
    p_user_id: invitedUser.id,
  })

  if (assignError) {
    // Si une course concurrente a gagné, supprimer le compte fraîchement créé
    // évite de laisser une invitation sans affiliation.
    if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
    return reply({ error: assignError.message || 'Impossible d’attribuer le rôle administrateur.' }, 409)
  }

  return reply({
    success: true,
    email,
    invited: createdByInvitation,
    verification_sent: verificationSent,
    message: createdByInvitation
      ? 'Invitation envoyée. Le premier administrateur pourra définir son mot de passe depuis le lien reçu.'
      : verificationSent
        ? 'Le compte existant a été rattaché. Un mail de confirmation vient de lui être renvoyé.'
        : 'Le compte existant a été rattaché comme administrateur. Il peut se connecter avec ses identifiants habituels.',
  })
})
