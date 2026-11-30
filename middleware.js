import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'

export async function middleware(request) {
  const requestHeaders = new Headers(request.headers)
  // Ces en-têtes sont internes : ne jamais accepter leur valeur depuis le navigateur.
  requestHeaders.delete('x-lms-organization-id')
  requestHeaders.delete('x-lms-organization-slug')

  let response = NextResponse.next({ request: { headers: requestHeaders } })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookies) => cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options)),
      },
    }
  )

  const match = request.nextUrl.pathname.match(/^\/espace\/([a-z0-9-]+)(\/.*)?$/i)
  if (match) {
    const slug = match[1].toLowerCase()
    const { data: site, error } = await supabase
      .from('organization_sites')
      .select('organization_id, slug')
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle()

    if (error) {
      return new NextResponse('Impossible de vérifier cet espace pour le moment.', { status: 503 })
    }
    if (!site) {
      return new NextResponse('Cet espace de formation est introuvable ou désactivé.', { status: 404 })
    }

    requestHeaders.set('x-lms-organization-id', site.organization_id)
    requestHeaders.set('x-lms-organization-slug', site.slug)

    const destination = request.nextUrl.clone()
    destination.pathname = match[2] || '/'
    response = NextResponse.rewrite(destination, { request: { headers: requestHeaders } })
  }

  // Rafraîchit la session Supabase sur les pages tenant et les routes globales.
  await supabase.auth.getUser()
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
