// Règles de présence des classes virtuelles.
const MANAGER_ROLES = ['org_admin', 'trainer']

export function canSyncAttendance(memberships, targetOrganizationId) {
  return (memberships || []).some((m) =>
    m.role === 'platform_admin' ||
    (Boolean(targetOrganizationId) && m.organization_id === targetOrganizationId && MANAGER_ROLES.includes(m.role)))
}

export const ROSTER_SELECT = 'enrollments(status,learners(id,email,external_reference,is_active))'

export function rosterFromRows(rows) {
  return (rows || [])
    .filter((r) => r.enrollments?.status !== 'cancelled' && r.enrollments?.learners?.is_active)
    .map((r) => r.enrollments.learners)
}

const normalize = (v) => String(v || '').trim().toLowerCase()

// Rapprochement parmi les seuls inscrits de la session. L'adresse prime ; en cas de doute, personne.
export function matchRoster(roster, { email, externalId } = {}) {
  const wanted = normalize(email)
  const found = wanted
    ? roster.filter((l) => normalize(l.email) === wanted)
    : externalId ? roster.filter((l) => l.external_reference === externalId) : []
  const ids = [...new Set(found.map((l) => l.id))]
  return ids.length === 1 ? ids[0] : null
}

export function teamsAttendance(record, session) {
  const intervals = record?.attendanceIntervals || []
  const seconds = intervals.reduce((sum, i) => {
    const span = new Date(i.leaveDateTime || i.joinDateTime).getTime() - new Date(i.joinDateTime).getTime()
    return sum + (Number.isFinite(span) ? Math.max(0, Math.floor(span / 1000)) : 0)
  }, 0)
  const total = Math.max(1, Math.floor((new Date(session.end_at) - new Date(session.start_at)) / 1000))
  return {
    seconds,
    percent: Math.min(100, Math.round(seconds / total * 10000) / 100),
    firstJoin: intervals.map((i) => i.joinDateTime).filter(Boolean).sort()[0] || null,
    lastLeave: intervals.map((i) => i.leaveDateTime).filter(Boolean).sort().at(-1) || null
  }
}
