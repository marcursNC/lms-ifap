import '@fontsource/lato/400.css'
import '@fontsource/lato/700.css'
import '@fontsource/lato/900.css'
import './globals.css'
import { headers } from 'next/headers'
import { TenantProvider } from '../components/TenantContext'

export const metadata = {
  title: 'LMS IFAP',
  description: 'Plateforme LMS multi-organisations IFAP',
}

export default async function RootLayout({ children }) {
  const requestHeaders = await headers()
  const tenantSlug = requestHeaders.get('x-lms-organization-slug')

  return (
    <html lang="fr">
      <body>
        <TenantProvider slug={tenantSlug}>{children}</TenantProvider>
      </body>
    </html>
  )
}
