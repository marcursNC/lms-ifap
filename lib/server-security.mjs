// Contrôles d'accès des routes serveur. Un secret absent ferme la route.
import crypto from 'node:crypto'

function sameText(a, b) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

export function bearerAuthorized(header, secret) {
  if (!secret) return false
  return sameText(String(header || ''), `Bearer ${secret}`)
}

export function signatureValid(raw, signature, secret) {
  if (!secret || !signature) return false
  return sameText(String(signature), crypto.createHmac('sha256', secret).update(raw).digest('hex'))
}

// Les navigateurs lisent « \ » comme « / » et ignorent tabulations et retours à la ligne :
// on juge la destination après interprétation, pas sur le texte.
export function safeNextPath(next, origin) {
  if (typeof next !== 'string' || !next.startsWith('/')) return '/'
  const url = new URL(next, origin)
  if (url.origin !== new URL(origin).origin) return '/'
  return url.pathname + url.search + url.hash
}
