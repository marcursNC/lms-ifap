import Verification from './Verification'

export const metadata = { title: 'Vérification d’une attestation', robots: { index: false, follow: false } }

export default async function VerifyPage({ params }) {
  const { token } = await params
  return <Verification token={token} />
}
