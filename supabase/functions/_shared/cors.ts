export type EnvReader = { get(name: string): string | undefined }

function parseOrigin(value: string): string | null {
  try {
    const normalized = value.trim().replace(/\/$/, '')
    const url = new URL(normalized)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost')) return null
    if (url.origin !== normalized) return null
    return url.origin
  } catch {
    return null
  }
}

export function configuredOrigins(env: EnvReader): Set<string> {
  const values = [
    env.get('LMS_PUBLIC_URL') || '',
    ...(env.get('LMS_ALLOWED_ORIGINS') || '').split(','),
  ]
  const origins = new Set<string>()
  for (const value of values) {
    if (!value.trim()) continue
    const origin = parseOrigin(value)
    if (origin) origins.add(origin)
  }
  return origins
}

export function corsForRequest(
  request: Request,
  env: EnvReader = Deno.env,
): { allowed: boolean; headers: Headers } {
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  })
  const origin = request.headers.get('Origin')
  if (!origin) return { allowed: true, headers }
  if (origin === 'null' || !configuredOrigins(env).has(origin)) {
    return { allowed: false, headers }
  }
  headers.set('Access-Control-Allow-Origin', origin)
  return { allowed: true, headers }
}
