// Les navigateurs lisent « \ » comme « / » et ignorent tabulations et retours à la ligne :
// on juge la destination après interprétation, pas sur le texte.
export function safeNextPath(next, origin) {
  // Les backslashes et caractères de contrôle peuvent être normalisés par URL
  // comme des séparateurs de chemin ; on les refuse avant toute normalisation.
  if (typeof next !== 'string' || !next.startsWith('/') || /[\\\\\\u0000-\\u001f\\u007f]/.test(next)) return '/'
  const url = new URL(next, origin)
  if (url.origin !== new URL(origin).origin || url.pathname.startsWith('//')) return '/'
  return url.pathname + url.search + url.hash
}

export function loginTarget(search, origin) {
  return safeNextPath(new URLSearchParams(search).get('next') || '/', origin)
}
