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

export { safeNextPath } from './safe-path.mjs'
