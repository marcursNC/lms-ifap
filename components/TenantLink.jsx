'use client'

import NextLink from 'next/link'
import { usePathname } from 'next/navigation'
import { tenantPath } from '../lib/tenant-path.mjs'

export default function TenantLink({ href, ...props }) {
  const pathname = usePathname() || '/'
  const resolvedHref = typeof href === 'string' ? tenantPath(href, pathname) : href
  return <NextLink href={resolvedHref} {...props} />
}
