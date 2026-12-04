import RegistrationForm from '../../../../components/RegistrationForm'

export default async function EmployerRegistrationPage({ params }) {
  const { slug } = await params
  return <RegistrationForm employerSlug={slug} />
}
