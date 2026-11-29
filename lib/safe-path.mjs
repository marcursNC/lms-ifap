// Les navigateurs lisent « \ » comme « / » et ignorent tabulations et retours à la ligne :
// on juge la destination après interprétation, pas sur le texte.
export function safeNextPath(next, origin) {
  if (typeof next !== 'string' || !next.startsWith('/')) return '/'
  const url = new URL(next, origin)
  if (url.origin !== new URL(origin).origin) return '/'
  return url.pathname + url.search + url.hash
}

export function loginTarget(search, origin) {
  return safeNextPath(new URLSearchParams(search).get('next') || '/', origin)
}
