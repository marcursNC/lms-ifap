// Un agent garde son compte toute sa vie : une fiche par période chez un employeur (public.my_affiliations).

// Un compte sans aucune appartenance (agent parti) est un compte stagiaire. null : rôle pas encore connu.
export const isLearnerAccount = (role) => role === 'learner' || role === ''

export const usablePeriods = (periods) => periods.filter((p) => p.is_active)
export const currentPeriod = (periods) => usablePeriods(periods).find((p) => !p.ended_on) || null

const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/^1 /, '1er ')
export const periodText = (p) => p.ended_on ? `Du ${day(p.started_on)} au ${day(p.ended_on)}` : `Depuis le ${day(p.started_on)}`

export const pastEmployer = (learnerId, periods) => periods.find((p) => p.learner_id === learnerId && p.ended_on)?.organization_name || ''

// Un agent revenu chez un employeur peut avoir deux inscriptions à la même formation.
export function pickEnrollment(rows, periods, wanted) {
  const usable = new Map(usablePeriods(periods).map((p) => [p.learner_id, p]))
  const mine = rows.filter((r) => usable.has(r.learner_id))
  if (wanted) return mine.find((r) => r.id === wanted) || null
  const rank = (r) => {
    const p = usable.get(r.learner_id)
    return `${r.status === 'cancelled' ? 0 : 1}${p.ended_on ? 0 : 1}${p.started_on}`
  }
  return [...mine].sort((a, b) => rank(b).localeCompare(rank(a)) || a.id.localeCompare(b.id))[0] || null
}

export const withInscription = (path, enrollmentId) => enrollmentId ? `${path}?inscription=${enrollmentId}` : path
