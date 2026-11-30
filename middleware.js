import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'

export async function middleware(request) {
  const requestHeaders = new Headers(request.headers)
  // Les valeurs reçues du navigateur ne sont jamais considérées comme fiables.
  requestHeaders.delete('x-lms-organization-id')
  requestHeaders.delete('x-lms-organization-slug')

  let response = NextResponse.next({ request: { headers: requestHeaders } })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          // Met à jour le contexte de la requête et les cookies de réponse
          // selon le modèle SSR recommandé par Supabase.
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          requestHeaders.set('cookie', request.cookies.toString())
          response = NextResponse.next({ request: { headers: requestHeaders } })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  // Rafraîchit la session avant toute lecture protégée par RLS.
  const { data: { user } } = await supabase.auth.getUser()

  const match = request.nextUrl.pathname.match(/^\/espace\/([a-z0-9-]+)(\/.*)?$/i)
  if (!match) return response

  const slug = match[1].toLowerCase()
  const { data: site, error } = await supabase
    .from('organization_sites')
    .select('organization_id, slug')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()

  if (error) {
    const unavailable = new NextResponse('Impossible de vérifier cet espace pour le moment.', { status: 503 })
    response.cookies.getAll().forEach(cookie => unavailable.cookies.set(cookie))
    return unavailable
  }
  if (!site) {
    const missing = new NextResponse('Cet espace de formation est introuvable ou désactivé.', { status: 404 })
    response.cookies.getAll().forEach(cookie => missing.cookies.set(cookie))
    return missing
  }

  // Un utilisateur déjà connecté ne peut pas ouvrir l'espace d'un autre employeur.
  // La politique RLS members_select ne lui retourne que ses propres affiliations,
  // sauf s'il est administrateur de plateforme.
  const tenantRelativePath = match[2] || '/'
  const publicTenantPaths = new Set(['/login', '/register', '/inscription-en-attente', '/auth/callback'])

  // Les pages publiques d'authentification et d'attente restent accessibles avant approbation.
  if (user && !publicTenantPaths.has(tenantRelativePath)) {
    const { data: memberships, error: membershipError } = await supabase
      .from('organization_members')
      .select('organization_id, role')
      .eq('user_id', user.id)
      .eq('is_active', true)

    if (membershipError) {
      const unavailable = new NextResponse('Impossible de vérifier vos droits sur cet espace.', { status: 503 })
      response.cookies.getAll().forEach(cookie => unavailable.cookies.set(cookie))
      return unavailable
    }

    const memberOfSpace = (memberships || []).some(row => row.organization_id === site.organization_id)
    const platformAdmin = (memberships || []).some(row => row.role === 'platform_admin')
    if (!memberOfSpace && !platformAdmin) {
      const forbidden = new NextResponse('Votre compte ne dispose pas d’un accès à cet espace de formation.', { status: 403 })
      response.cookies.getAll().forEach(cookie => forbidden.cookies.set(cookie))
      return forbidden
    }
  }

  requestHeaders.set('x-lms-organization-id', site.organization_id)
  requestHeaders.set('x-lms-organization-slug', site.slug)

  const destination = request.nextUrl.clone()
  destination.pathname = match[2] || '/'
  const rewritten = NextResponse.rewrite(destination, { request: { headers: requestHeaders } })
  response.cookies.getAll().forEach(cookie => rewritten.cookies.set(cookie))
  return rewritten
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
