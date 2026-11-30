import { headers } from 'next/headers'
import RegistrationForm from '../../components/RegistrationForm'

export default async function RegisterPage() {
  const requestHeaders = await headers()
  const employerSlug = requestHeaders.get('x-lms-organization-slug')
  return <RegistrationForm employerSlug={employerSlug} />
}
