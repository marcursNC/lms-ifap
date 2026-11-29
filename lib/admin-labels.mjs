// Libellés des écrans de gestion : la base garde ses codes, l'écran parle français.

const COURSE = { published: ['Publiée', 'done'], draft: ['Brouillon', 'now'], archived: ['Archivée', ''] }
export function courseStatus(status) {
  const [label, tone] = COURSE[status] || ['—', '']
  return { label, tone }
}

const SESSION_MODES = { presentiel: 'Présentiel', visio: 'Visio', hybride: 'Hybride' }
export const sessionModeLabel = mode => SESSION_MODES[mode] || '—'

const EXCERPT_MAX = 140
export function excerpt(course) {
  const summary = String(course?.summary ?? '').trim()
  const text = summary || String(course?.description ?? '').trim().split('\n')[0].trim()
  if (!text) return 'Sans description'
  if (text.length <= EXCERPT_MAX) return text
  const cut = text.slice(0, EXCERPT_MAX + 1)
  const space = cut.lastIndexOf(' ')
  return `${cut.slice(0, space > 0 ? space : EXCERPT_MAX).trimEnd()}…`
}

export const noCertificateText = isLearner => isLearner
  ? 'Vous n’avez pas encore d’attestation. Elle apparaît ici quand une formation est validée.'
  : 'Aucune attestation à afficher. Une attestation apparaît ici quand une formation est validée, dans le périmètre que votre compte peut consulter.'

const FILTERS = [['published', 'Publiées'], ['draft', 'Brouillons'], ['archived', 'Archivées']]
export const byState = (rows, key) => key === 'all' ? rows : rows.filter(r => r.status === key)
export const stateFilters = rows => [
  { key: 'all', label: 'Toutes', count: rows.length },
  ...FILTERS.map(([key, label]) => ({ key, label, count: byState(rows, key).length })).filter(f => f.key !== 'archived' || f.count)
]

export const overview = ({ courses, enrollments, certificates }) => [
  { label: 'Formations publiées', icon: 'book', value: byState(courses, 'published').length },
  { label: 'Inscriptions', icon: 'users', value: enrollments.length },
  { label: 'Inscriptions terminées', icon: 'check', value: enrollments.filter(e => e.status === 'completed').length },
  { label: 'Attestations en cours de validité', icon: 'award', value: certificates.filter(c => !c.revoked_at).length }
]

const PERIODS = { all: 'depuis le début', 30: '30 derniers jours', 90: '90 derniers jours', 365: '12 derniers mois' }
export const scopeText = (organization, period) => `${organization || 'Toutes les organisations de votre périmètre'}, ${PERIODS[period]}`
