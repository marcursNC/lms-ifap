import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { safeNextPath } from '../../../lib/server-security.mjs'

export async function GET(request) {
  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get('code')
  const safeNext = safeNextPath(requestUrl.searchParams.get('next') || '/', requestUrl.origin)

  if (!code) {
    return NextResponse.redirect(new URL('/login?error=missing_auth_code', requestUrl.origin))
  }

  const response = NextResponse.redirect(new URL(safeNext, requestUrl.origin))
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
        },
      },
    }
  )

  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    return NextResponse.redirect(new URL('/login?error=auth_callback', requestUrl.origin))
  }

  return response
}
