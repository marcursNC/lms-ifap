import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { safeNextPath } from '../../../lib/server-security.mjs'
import { tenantPath } from '../../../lib/tenant-path.mjs'

export async function GET(request) {
  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get('code')
  let tenantSlug = request.headers.get('x-lms-organization-slug')
  let tenantBase = tenantSlug ? `/espace/${tenantSlug}` : '/'
  let destination = tenantPath(
    safeNextPath(requestUrl.searchParams.get('next') || '/', requestUrl.origin),
    tenantBase
  )

  if (!code) {
    return NextResponse.redirect(new URL(tenantPath('/login?error=missing_auth_code', tenantBase), requestUrl.origin))
  }

  const response = NextResponse.redirect(new URL(destination, requestUrl.origin))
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
    return NextResponse.redirect(new URL(tenantPath('/login?error=auth_callback', tenantBase), requestUrl.origin))
  }

  // Les métadonnées transportent les champs du formulaire ; la RPC SQL
  // revalide l'utilisateur, l'employeur, l'e-mail confirmé et les droits.
  const { data: { user } } = await supabase.auth.getUser()
  const metadata = user?.user_metadata || {}
  if (metadata.organization_id && metadata.first_name && metadata.last_name) {
    if (tenantSlug) {
      const { data: site, error: siteError } = await supabase
        .from('organization_sites')
        .select('organization_id')
        .eq('slug', tenantSlug)
        .eq('is_active', true)
        .maybeSingle()
      if (siteError || !site || site.organization_id !== metadata.organization_id) {
        destination = tenantPath('/register?error=registration', tenantBase)
        response.headers.set('Location', new URL(destination, requestUrl.origin).toString())
        return response
      }
    }

    const { data: status, error: registrationError } = await supabase.rpc('submit_organization_registration', {
      p_organization_id: metadata.organization_id,
      p_first_name: metadata.first_name,
      p_last_name: metadata.last_name,
      p_job_title: metadata.job_title || null,
      p_department: metadata.department || null,
    })

    if (registrationError) {
      destination = tenantPath('/register?error=registration', tenantBase)
    } else {
      // Un inscrit depuis la page générale est dirigé vers le portail de son employeur.
      if (!tenantSlug) {
        const { data: site } = await supabase
          .from('organization_sites')
          .select('slug')
          .eq('organization_id', metadata.organization_id)
          .eq('is_active', true)
          .maybeSingle()
        tenantSlug = site?.slug || null
        tenantBase = tenantSlug ? `/espace/${tenantSlug}` : '/'
      }
      const nextPath = status === 'approved' ? '/learner' : '/inscription-en-attente'
      destination = tenantPath(nextPath, tenantBase)
    }
  }

  response.headers.set('Location', new URL(destination, requestUrl.origin).toString())
  return response
}
