'use client'

import NextLink from 'next/link'
import { tenantPath } from '../lib/tenant-path.mjs'
import { useTenantSlug } from './TenantContext'

export default function TenantLink({ href, ...props }) {
  const slug = useTenantSlug()
  const tenantBase = slug ? `/espace/${slug}` : '/'
  const resolvedHref = typeof href === 'string' ? tenantPath(href, tenantBase) : href
  return <NextLink href={resolvedHref} {...props} />
}
