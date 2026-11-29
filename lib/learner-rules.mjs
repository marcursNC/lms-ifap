// Ce que le stagiaire voit de ses parcours. La base reste seule juge de l'achèvement.
import { ENROLLMENT_LABELS, isActiveEnrollment, isCompleted } from './enrollment-rules.mjs'

const CLOSED = ['completed', 'awaiting_validation', 'pending']
// Un déploiement archivé n'est plus lisible par le stagiaire.
const isOpen = (r) => Boolean(r.deployments?.courses) && r.deployments.status !== 'archived'

export function learnerOverview(rows) {
  // les parcours retirés ne comptent que s'ils ont été terminés
  const counted = rows.filter((r) => isActiveEnrollment(r) && (isOpen(r) || isCompleted(r)))
  const cards = counted.filter((r) => r.deployments?.courses)
  return {
    cards,
    next: cards.find((r) => isOpen(r) && !CLOSED.includes(r.status)) || null,
    active: counted.filter((r) => !isCompleted(r)).length,
    completed: counted.filter(isCompleted).length,
    average: counted.length ? Math.round(counted.reduce((n, r) => n + Number(r.progress || 0), 0) / counted.length) : 0
  }
}

export function moduleState(module, { resources, modules, status }) {
  if (!module.id) return { done: false, canValidate: false, blocked: false }
  const required = module.resources.filter((r) => r.is_required)
  const done = modules.has(module.id) || (required.length > 0 && required.every((r) => resources.has(r.id)))
  const open = !['completed', 'awaiting_validation', 'cancelled', 'pending'].includes(status)
  return { done, canValidate: !done && !required.length && open, blocked: !done && required.length > 0 }
}

export function cardState(row, attested) {
  const { status } = row
  const percent = Math.round(Number(row.progress || 0))
  if (status === 'completed') return { label: ENROLLMENT_LABELS.completed, tone: 'done', action: 'Revoir', attestation: attested }
  if (status === 'awaiting_validation') return { label: ENROLLMENT_LABELS[status], tone: 'now', action: 'Revoir', attestation: false }
  if (status === 'pending') return { label: ENROLLMENT_LABELS[status], tone: 'new', action: 'Voir', attestation: false }
  if (status === 'started' || status === 'in_progress' || percent > 0) {
    return { label: percent > 0 && percent < 100 ? `En cours, ${percent} %` : 'En cours', tone: 'now', action: 'Reprendre', attestation: false }
  }
  return { label: ENROLLMENT_LABELS.not_started, tone: 'new', action: 'Commencer', attestation: false }
}

export const resumeTarget = (resources, done) =>
  resources.find((r) => r.is_required && !done.has(r.id)) || resources[0] || null
