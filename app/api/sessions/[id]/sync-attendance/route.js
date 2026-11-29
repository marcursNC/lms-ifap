import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { ROSTER_SELECT, canSyncAttendance, matchRoster, rosterFromRows, teamsAttendance } from '../../../../../lib/attendance-rules.mjs'

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('Configuration Supabase serveur manquante: NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis.')
  }
  return createClient(url, key, { auth: { persistSession: false } })
}

async function graphToken() {
  const tenant = process.env.MS_TENANT_ID
  const client = process.env.MS_CLIENT_ID
  const secret = process.env.MS_CLIENT_SECRET
  if (!tenant || !client || !secret) {
    throw new Error('Teams non configuré: MS_TENANT_ID, MS_CLIENT_ID et MS_CLIENT_SECRET sont requis.')
  }
  const body = new URLSearchParams({
    client_id: client,
    client_secret: secret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials'
  })
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store'
  })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error_description || 'Échec de l’authentification Microsoft Graph.')
  return d.access_token
}

export async function POST(req, { params }) {
  const { id } = await params
  let admin
  let authorized = false
  try {
    const auth = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: { getAll: () => req.cookies.getAll(), setAll: () => {} } })
    const { data: { user } } = await auth.auth.getUser()
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 })
    admin = getAdminClient()
    const { data: memberships, error: membershipError } = await admin.from('organization_members').select('role,organization_id').eq('user_id', user.id)
    if (membershipError) throw membershipError
    if (!memberships?.some((m) => ['platform_admin', 'org_admin', 'trainer'].includes(m.role))) return Response.json({ error: 'forbidden' }, { status: 403 })

    const { data: session, error } = await admin
      .from('sessions')
      .select('id,start_at,end_at,external_provider,external_meeting_id,external_organizer_user_id,required_attendance_percent,deployments(target_organization_id)')
      .eq('id', id)
      .single()

    if (error || !session) return Response.json({ error: 'session_not_found' }, { status: 404 })
    if (!canSyncAttendance(memberships, session.deployments?.target_organization_id)) return Response.json({ error: 'forbidden' }, { status: 403 })
    authorized = true

    if (
      session.external_provider !== 'microsoft_teams' ||
      !session.external_meeting_id ||
      !session.external_organizer_user_id
    ) {
      return Response.json({
        error: 'teams_session_not_configured',
        message: 'Renseignez le fournisseur Teams, l’ID de réunion et l’ID utilisateur de l’organisateur.'
      }, { status: 400 })
    }

    await admin.from('sessions').update({ attendance_sync_status: 'pending' }).eq('id', id)

    const token = await graphToken()
    const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(session.external_organizer_user_id)}/onlineMeetings/${encodeURIComponent(session.external_meeting_id)}/attendanceReports`
    const list = await fetch(`${base}?$expand=attendanceRecords`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store'
    })
    const data = await list.json()

    if (!list.ok) {
      throw new Error(data.error?.message || 'Microsoft Graph n’a pas retourné le rapport de présence.')
    }

    const report = (data.value || [])[0]
    if (!report) {
      throw new Error('Aucun rapport de présence Teams disponible. Le rapport est généralement disponible après la fin de la réunion.')
    }

    const records = report.attendanceRecords || []
    const { data: rosterRows, error: rosterError } = await admin.from('session_enrollments').select(ROSTER_SELECT).eq('session_id', id)
    if (rosterError) throw rosterError
    const roster = rosterFromRows(rosterRows)
    let matched = 0

    for (const record of records) {
      const learnerId = matchRoster(roster, { email: record.emailAddress })
      if (!learnerId) continue

      const { seconds, percent, firstJoin, lastLeave } = teamsAttendance(record, session)
      const { error: attendanceError } = await admin.from('attendance').upsert({
        session_id: id,
        learner_id: learnerId,
        present: percent > 0,
        checked_at: new Date().toISOString(),
        joined_at: firstJoin,
        left_at: lastLeave,
        attended_seconds: seconds,
        attendance_percent: percent,
        source: 'microsoft_teams',
        external_participant_id: record.identity?.user?.id || null,
        participation_data: record
      }, { onConflict: 'session_id,learner_id' })
      if (attendanceError) throw attendanceError

      matched++
    }

    await admin.from('sessions')
      .update({
        attendance_sync_status: 'synced',
        last_attendance_sync_at: new Date().toISOString()
      })
      .eq('id', id)

    return Response.json({ ok: true, reports: 1, records: records.length, matched })
  } catch (e) {
    console.error(e)
    if (admin && authorized) {
      await admin.from('sessions').update({ attendance_sync_status: 'error' }).eq('id', id)
    }
    return Response.json({ error: 'teams_sync_failed', message: e.message }, { status: 500 })
  }
}
