import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function defaultKeySet(name: string) {
  try {
    const keys = JSON.parse(Deno.env.get(name) || '{}')
    return keys.default || Object.values(keys)[0] || null
  } catch {
    return null
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function isExistingEmail(error: { code?: string; message?: string } | null) {
  if (!error) return false
  return error.code === 'email_exists'
    || /already (been )?(registered|exists)|email.*already/i.test(error.message || '')
}

async function findUserByEmail(admin: any, email: string) {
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
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405)

  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return json({ error: 'Authentification requise.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
    || defaultKeySet('SUPABASE_PUBLISHABLE_KEYS')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    || Deno.env.get('SUPABASE_SECRET_KEY')
    || defaultKeySet('SUPABASE_SECRET_KEYS')
  const publicAppUrl = Deno.env.get('LMS_PUBLIC_URL')

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !publicAppUrl) {
    return json({ error: 'Configuration serveur incomplète (clés Supabase et LMS_PUBLIC_URL).' }, 500)
  }

  let appUrl: URL
  try {
    appUrl = new URL(publicAppUrl)
    if (appUrl.protocol !== 'https:' && appUrl.hostname !== 'localhost') throw new Error('HTTPS requis')
    if (appUrl.pathname !== '/' || appUrl.search || appUrl.hash) throw new Error('Origine uniquement')
  } catch {
    return json({ error: 'LMS_PUBLIC_URL doit être une URL HTTPS valide, sans chemin.' }, 500)
  }

  let payload: {
    organization_id?: string
    email?: string
    role?: string
    first_name?: string
    last_name?: string
  }
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'Corps JSON invalide.' }, 400)
  }

  const organizationId = payload.organization_id?.trim()
  const email = payload.email?.trim().toLowerCase()
  const role = payload.role?.trim()
  const firstName = payload.first_name?.trim() || ''
  const lastName = payload.last_name?.trim() || ''

  if (!organizationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    return json({ error: 'Identifiant d’organisation invalide.' }, 400)
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Adresse email invalide.' }, 400)
  }
  if (!['platform_admin', 'org_admin', 'trainer', 'learner'].includes(role || '')) {
    return json({ error: 'Rôle invalide.' }, 400)
  }
  if (role === 'learner' && (!firstName || !lastName || firstName.length > 100 || lastName.length > 100)) {
    return json({ error: 'Le prénom et le nom sont obligatoires pour inviter un apprenant.' }, 400)
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: callerData, error: callerError } = await callerClient.auth.getUser(token)
  if (callerError || !callerData.user) return json({ error: 'Session invalide ou expirée.' }, 401)

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: callerMemberships, error: callerMembershipError } = await admin
    .from('organization_members')
    .select('organization_id,role,is_active')
    .eq('user_id', callerData.user.id)
    .eq('is_active', true)

  if (callerMembershipError) return json({ error: 'Impossible de vérifier vos droits.' }, 500)
  const isPlatformAdmin = (callerMemberships || []).some((m: any) => m.role === 'platform_admin')
  const isOrgAdmin = (callerMemberships || []).some((m: any) =>
    m.organization_id === organizationId && m.role === 'org_admin'
  )
  if (!isPlatformAdmin && !isOrgAdmin) {
    return json({ error: 'Action réservée à un administrateur de cet employeur ou à l’administration centrale.' }, 403)
  }
  if (role === 'platform_admin' && !isPlatformAdmin) {
    return json({ error: 'Seule l’administration centrale peut attribuer le rôle platform_admin.' }, 403)
  }

  const { data: site, error: siteError } = await admin
    .from('organization_sites')
    .select('slug,is_active')
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (siteError) return json({ error: 'Impossible de vérifier l’espace employeur.' }, 500)
  if (!site || !site.is_active) return json({ error: 'Espace employeur introuvable ou inactif.' }, 404)

  // La vérification du membre cible se fait après résolution de son compte Auth.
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
      return json({ error: error instanceof Error ? error.message : 'Impossible de retrouver le compte existant.' }, 500)
    }
    if (!invitedUser) return json({ error: 'Le compte existe dans Auth mais reste introuvable.' }, 409)
  } else {
    return json({ error: inviteError?.message || 'L’invitation email a échoué.' }, 400)
  }

  if (!invitedUser) return json({ error: 'Le compte Auth n’a pas pu être déterminé.' }, 500)

  const { data: targetMembership, error: targetMembershipError } = await admin
    .from('organization_members')
    .select('id,is_active')
    .eq('organization_id', organizationId)
    .eq('user_id', invitedUser.id)
    .maybeSingle()

  if (targetMembershipError) {
    if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
    return json({ error: 'Impossible de vérifier le rattachement existant.' }, 500)
  }
  if (targetMembership) {
    if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
    return json({
      error: targetMembership.is_active
        ? 'Ce compte appartient déjà à cet employeur. Modifiez son rôle depuis la liste des membres.'
        : 'Ce compte est déjà rattaché mais suspendu. Réactivez-le depuis la liste des membres.',
    }, 409)
  }

  if (role === 'learner') {
    const { data: activeAffiliations, error: affiliationError } = await admin
      .from('learners')
      .select('id,organization_id')
      .eq('user_id', invitedUser.id)
      .is('ended_on', null)
      .limit(2)

    if (affiliationError) {
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: 'Impossible de vérifier les affiliations actives de cet agent.' }, 500)
    }
    if ((activeAffiliations || []).length > 1) {
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: 'Plusieurs affiliations actives existent déjà pour ce compte. Une vérification administrative est nécessaire.' }, 409)
    }
    if ((activeAffiliations || []).some((item: any) => item.organization_id !== organizationId)) {
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: 'Cet agent possède déjà une affiliation active auprès d’un autre employeur. Clôturez-la avant de le rattacher ici.' }, 409)
    }
  }

  let verificationSent = false
  if (!createdByInvitation && !invitedUser.email_confirmed_at) {
    const { error: resendError } = await admin.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: redirectTo.toString() },
    })
    if (resendError) return json({ error: `Le compte existe mais le mail de confirmation n’a pas pu être renvoyé : ${resendError.message}` }, 400)
    verificationSent = true
  }

  const { error: memberError } = await admin
    .from('organization_members')
    .insert({ organization_id: organizationId, user_id: invitedUser.id, role, is_active: true })

  if (memberError) {
    if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
    return json({ error: memberError.message || 'Impossible de rattacher ce compte à l’employeur.' }, 409)
  }

  if (role === 'learner') {
    const { data: linkedProfiles, error: linkedProfileError } = await admin
      .from('learners')
      .select('id,user_id')
      .eq('organization_id', organizationId)
      .eq('user_id', invitedUser.id)
      .is('ended_on', null)
      .limit(1)

    if (linkedProfileError) {
      await admin.from('organization_members').delete().eq('organization_id', organizationId).eq('user_id', invitedUser.id)
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: 'Impossible de vérifier la fiche apprenant déjà rattachée.' }, 500)
    }

    const { data: emailProfiles, error: profileLookupError } = linkedProfiles?.length
      ? { data: linkedProfiles, error: null }
      : await admin
          .from('learners')
          .select('id,user_id')
          .eq('organization_id', organizationId)
          .eq('email', email)
          .is('ended_on', null)
          .limit(1)

    if (profileLookupError) {
      await admin.from('organization_members').delete().eq('organization_id', organizationId).eq('user_id', invitedUser.id)
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: 'Impossible de vérifier la fiche apprenant existante.' }, 500)
    }

    const profile = emailProfiles?.[0]
    if (profile?.user_id && profile.user_id !== invitedUser.id) {
      await admin.from('organization_members').delete().eq('organization_id', organizationId).eq('user_id', invitedUser.id)
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: 'Une fiche apprenant portant cette adresse est déjà reliée à un autre compte.' }, 409)
    }

    const profileResult = profile
      ? await admin.from('learners').update({ user_id: invitedUser.id, is_active: true, first_name: firstName, last_name: lastName }).eq('id', profile.id)
      : await admin.from('learners').insert({
          organization_id: organizationId,
          user_id: invitedUser.id,
          first_name: firstName,
          last_name: lastName,
          email,
          is_active: true,
        })

    if (profileResult.error) {
      await admin.from('organization_members').delete().eq('organization_id', organizationId).eq('user_id', invitedUser.id)
      if (createdByInvitation) await admin.auth.admin.deleteUser(invitedUser.id)
      return json({ error: `Le compte est créé mais la fiche apprenant n’a pas pu être préparée : ${profileResult.error.message}` }, 500)
    }
  }

  return json({
    success: true,
    email,
    invited: createdByInvitation,
    verification_sent: verificationSent,
    role,
    message: createdByInvitation
      ? 'Invitation envoyée. Le nouvel utilisateur pourra définir son mot de passe depuis le lien reçu.'
      : verificationSent
        ? 'Le compte existant a été rattaché. Un mail de confirmation vient de lui être renvoyé.'
        : 'Le compte existant a été rattaché à cet employeur sans modifier ses identifiants.',
  })
})
