'use client'

import { createContext, useContext } from 'react'

const TenantContext = createContext(null)

export function TenantProvider({ slug, children }) {
  return <TenantContext.Provider value={slug || null}>{children}</TenantContext.Provider>
}

export function useTenantSlug() {
  return useContext(TenantContext)
}
