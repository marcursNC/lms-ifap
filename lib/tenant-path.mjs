export function tenantSlugFromPath(pathname) {
  const match = String(pathname || '').match(/^\/espace\/([a-z0-9-]+)(?:\/|$)/i)
  return match?.[1] || null
}

export function tenantPath(path, pathname = '/') {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return path
  const slug = tenantSlugFromPath(pathname)
  if (!slug || path === '/espace' || path.startsWith('/espace/')) return path
  const prefix = `/espace/${slug}`
  return path === '/' ? prefix : `${prefix}${path}`
}
