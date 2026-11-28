// Règles de l'attestation : données du document et état de la vérification publique.
const ZONE = 'Pacific/Noumea'

export const formatDate = value => value
  ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: ZONE }).format(new Date(value))
  : ''

export function formatDuration(minutes) {
  if (!minutes || minutes < 0) return ''
  const h = Math.floor(minutes / 60), m = minutes % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

export function attestationData(row, origin) {
  if (row.revoked_at) throw new Error('Cette attestation est révoquée.')
  const enrollment = row.enrollments, learner = enrollment?.learners, course = enrollment?.deployments?.courses
  const learnerName = [learner?.first_name, learner?.last_name].filter(Boolean).join(' ').trim()
  if (!learnerName || !course?.title || !row.issuer_name || !row.certificate_number || !row.verification_url)
    throw new Error('Informations incomplètes : l’attestation ne peut pas être produite avec votre accès.')
  return {
    learnerName,
    courseTitle: course.title.trim(),
    duration: formatDuration(course.duration_minutes),
    completedOn: formatDate(enrollment.completed_at),
    issuedOn: formatDate(row.issued_at),
    issuerName: row.issuer_name,
    certificateNumber: row.certificate_number,
    verifyUrl: new URL(row.verification_url, origin).href,
  }
}

export const attestationFileName = number => `attestation-${String(number).replace(/[^A-Za-z0-9-]/g, '')}.pdf`

export function verificationState({ data, error }) {
  // 22P02 : le jeton de l'adresse n'a pas la forme attendue.
  if (error) return { state: error.code === '22P02' ? 'unknown' : 'error' }
  const attestation = data?.[0]
  if (!attestation) return { state: 'unknown' }
  return { state: attestation.revoked_at ? 'revoked' : 'valid', attestation }
}
