export function tenantSlugFromPath(pathname) {
  const match = String(pathname || '').match(/^\/espace\/([a-z0-9-]+)(?:\/|$)/i)
  return match?.[1] || null
}

export function tenantPath(path, pathname = '/') {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return path
  const slug = tenantSlugFromPath(pathname)
  if (!slug) return path

  const prefix = `/espace/${slug}`
  if (path === '/espace' || path === prefix || path.startsWith(`${prefix}/`)) return path

  // Une redirection fournie en paramètre ne doit pas permettre de quitter
  // l'espace employeur courant pour atterrir dans celui d'un autre employeur.
  if (path.startsWith('/espace/')) return prefix

  return path === '/' ? prefix : `${prefix}${path}`
}
