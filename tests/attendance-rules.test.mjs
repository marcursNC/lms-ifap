import test from 'node:test'
import assert from 'node:assert/strict'
import { canSyncAttendance, rosterFromRows, matchRoster, teamsAttendance } from '../lib/attendance-rules.mjs'

test('synchronisation : gestionnaire ou formateur de l’organisation cible, ou admin plateforme', () => {
  const m = (role, organization_id) => ({ role, organization_id })
  assert.equal(canSyncAttendance([m('org_admin', 'A')], 'A'), true)
  assert.equal(canSyncAttendance([m('learner', 'B'), m('trainer', 'A')], 'A'), true)
  assert.equal(canSyncAttendance([m('platform_admin', 'IFAP')], 'A'), true)
  assert.equal(canSyncAttendance([m('org_admin', 'B')], 'A'), false)
  assert.equal(canSyncAttendance([m('learner', 'A')], 'A'), false)
  assert.equal(canSyncAttendance([], 'A'), false)
  assert.equal(canSyncAttendance([m('org_admin', undefined)], undefined), false)
})

const row = (id, email, extra = {}) => ({ enrollments: { status: extra.status || 'enrolled', learners: { id, email, external_reference: extra.ref || null, is_active: extra.active ?? true } } })
const roster = rosterFromRows([
  row('1', 'Anne.Wamytan@mairie.nc'),
  row('2', 'jean_p@mairie.nc', { ref: 'M-002' }),
  row('3', 'annule@mairie.nc', { status: 'cancelled' }),
  row('4', 'inactif@mairie.nc', { active: false }),
  row('5', 'double@mairie.nc'),
  row('6', 'double@mairie.nc')
])

test('seuls les inscrits actifs de la session sont rapprochés', () => {
  assert.equal(matchRoster(roster, { email: ' anne.wamytan@MAIRIE.nc ' }), '1')
  assert.equal(matchRoster(roster, { email: 'agent@autre.nc' }), null)
  assert.equal(matchRoster(roster, { email: 'annule@mairie.nc' }), null)
  assert.equal(matchRoster(roster, { email: 'inactif@mairie.nc' }), null)
})
test('adresse comparée à l’identique : aucun joker', () => {
  assert.equal(matchRoster(roster, { email: '%@mairie.nc' }), null)
  assert.equal(matchRoster(roster, { email: 'jeanXp@mairie.nc' }), null)
})
test('rapprochement ambigu ou vide : personne', () => {
  assert.equal(matchRoster(roster, { email: 'double@mairie.nc' }), null)
  assert.equal(matchRoster(roster, {}), null)
  assert.equal(matchRoster(roster, { externalId: 'M-002' }), '2')
  assert.equal(matchRoster(roster, { email: 'inconnu@x.nc', externalId: 'M-002' }), null)
})
test('durée Teams cumulée, plafonnée à 100 %', () => {
  const session = { start_at: '2027-03-01T08:00:00Z', end_at: '2027-03-01T10:00:00Z' }
  const record = { attendanceIntervals: [
    { joinDateTime: '2027-03-01T09:00:00Z', leaveDateTime: '2027-03-01T09:30:00Z' },
    { joinDateTime: '2027-03-01T08:00:00Z', leaveDateTime: '2027-03-01T08:30:00Z' }
  ] }
  assert.deepEqual(teamsAttendance(record, session), { seconds: 3600, percent: 50, firstJoin: '2027-03-01T08:00:00Z', lastLeave: '2027-03-01T09:30:00Z' })
  assert.deepEqual(teamsAttendance({}, session), { seconds: 0, percent: 0, firstJoin: null, lastLeave: null })
})
