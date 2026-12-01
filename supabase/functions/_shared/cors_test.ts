function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`)
  }
}
import { corsForRequest, configuredOrigins } from './cors.ts'

const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] })

Deno.test('LMS_PUBLIC_URL et LMS_ALLOWED_ORIGINS forment une allowlist exacte', () => {
  const origins = configuredOrigins(env({
    LMS_PUBLIC_URL: 'https://lms.example.nc',
    LMS_ALLOWED_ORIGINS: 'https://portail.example.nc, https://autre.example.nc',
  }))
  assertEquals([...origins].sort(), [
    'https://autre.example.nc',
    'https://lms.example.nc',
    'https://portail.example.nc',
  ])
})

Deno.test('autorise une origine configurée et renvoie Vary: Origin', () => {
  const request = new Request('https://supabase.example/functions/v1/members', {
    headers: { Origin: 'https://lms.example.nc' },
  })
  const result = corsForRequest(request, env({ LMS_PUBLIC_URL: 'https://lms.example.nc' }))
  assertEquals(result.allowed, true)
  assertEquals(result.headers.get('Access-Control-Allow-Origin'), 'https://lms.example.nc')
  assertEquals(result.headers.get('Vary'), 'Origin')
})

Deno.test('refuse une origine non déclarée et l’origine opaque null', () => {
  for (const origin of ['https://evil.example', 'null']) {
    const request = new Request('https://supabase.example/functions/v1/members', { headers: { Origin: origin } })
    const result = corsForRequest(request, env({ LMS_PUBLIC_URL: 'https://lms.example.nc' }))
    assertEquals(result.allowed, false)
    assertEquals(result.headers.get('Access-Control-Allow-Origin'), null)
  }
})

Deno.test('accepte les appels serveur sans en-tête Origin sans ouvrir CORS', () => {
  const request = new Request('https://supabase.example/functions/v1/members')
  const result = corsForRequest(request, env({}))
  assertEquals(result.allowed, true)
  assertEquals(result.headers.get('Access-Control-Allow-Origin'), null)
})

Deno.test('ignore une valeur de configuration qui contient un chemin', () => {
  const origins = configuredOrigins(env({ LMS_ALLOWED_ORIGINS: 'https://lms.example.nc/espace/ifap' }))
  assertEquals(origins.size, 0)
})
