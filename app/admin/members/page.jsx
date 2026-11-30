'use client'

import { useEffect, useState } from 'react'
import Shell from '../../../components/Shell'
import { createClient } from '../../../lib/supabase-browser'
import { tenantSlugFromPath } from '../../../lib/tenant-path.mjs'

const ROLE_LABELS = {
  platform_admin: 'Administration centrale',
  org_admin: 'Administrateur employeur',
  trainer: 'Formateur',
  learner: 'Apprenant',
}
const ROLE_OPTIONS = ['org_admin', 'trainer', 'learner']

function errorMessage(error) {
  return error?.message || 'Une erreur est survenue.'
}

export default function OrganizationMembersPage() {
  const [organizations, setOrganizations] = useState([])
  const [organizationId, setOrganizationId] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const [platformAdmin, setPlatformAdmin] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('learner')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')

  async function loadMembers(supabase, orgId) {
    const { data: members, error: memberError } = await supabase
      .from('organization_members')
      .select('id,user_id,role,is_active')
      .eq('organization_id', orgId)
      .order('role')
    if (memberError) throw memberError

    const userIds = (members || []).map(member => member.user_id)
    let profiles = []
    if (userIds.length) {
      const { data, error: profileError } = await supabase
        .from('learners')
        .select('user_id,first_name,last_name,email,is_active')
        .eq('organization_id', orgId)
        .is('ended_on', null)
        .in('user_id', userIds)
      if (profileError) throw profileError
      profiles = data || []
    }
    const profileByUser = new Map(profiles.map(profile => [profile.user_id, profile]))
    setRows((members || []).map(member => ({
      ...member,
      profile: profileByUser.get(member.user_id) || null,
    })))
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      const supabase = createClient()
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (authError || !user) throw new Error('Connectez-vous pour gérer les membres.')

      const { data: ownMemberships, error: ownError } = await supabase
        .from('organization_members')
        .select('organization_id,role,is_active')
        .eq('user_id', user.id)
        .eq('is_active', true)
      if (ownError) throw ownError

      const isPlatform = (ownMemberships || []).some(item => item.role === 'platform_admin')
      const adminOrgIds = (ownMemberships || [])
        .filter(item => item.role === 'org_admin')
        .map(item => item.organization_id)
      setPlatformAdmin(isPlatform)

      const [{ data: orgData, error: orgError }, { data: sites, error: sitesError }] = await Promise.all([
        supabase.from('organizations').select('id,name,kind').order('name'),
        supabase.from('organization_sites').select('organization_id,slug'),
      ])
      if (orgError || sitesError) throw orgError || sitesError

      const availableOrganizations = (orgData || []).filter(org =>
        isPlatform || adminOrgIds.includes(org.id)
      )
      setOrganizations(availableOrganizations)

      const slug = typeof window !== 'undefined'
        ? tenantSlugFromPath(window.location.pathname)
        : null
      const tenantSite = slug ? (sites || []).find(site => site.slug === slug) : null
      let targetId = tenantSite?.organization_id || organizationId

      if (!targetId || !availableOrganizations.some(org => org.id === targetId)) {
        targetId = availableOrganizations.find(org => org.kind === 'ifap')?.id
          || availableOrganizations[0]?.id
          || ''
      }
      if (!targetId) throw new Error('Aucun espace administrable n’est associé à votre compte.')

      const target = availableOrganizations.find(org => org.id === targetId)
      setOrganizationId(targetId)
      setOrganizationName(target?.name || '')
      setAuthorized(true)
      await loadMembers(supabase, targetId)
    } catch (loadError) {
      setAuthorized(false)
      setRows([])
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function changeRole(member, nextRole) {
    if (nextRole === member.role) return
    setBusy(true)
    setError('')
    setMessage('')
    const { error: updateError } = await createClient().rpc('set_organization_member_role', {
      p_membership_id: member.id,
      p_role: nextRole,
    })
    if (updateError) setError(updateError.message)
    else setMessage('Rôle mis à jour.')
    await load()
    setBusy(false)
  }

  async function toggleMember(member) {
    setBusy(true)
    setError('')
    setMessage('')
    const { error: updateError } = await createClient().rpc('set_organization_member_active', {
      p_membership_id: member.id,
      p_is_active: !member.is_active,
    })
    if (updateError) setError(updateError.message)
    else setMessage(member.is_active
      ? 'Accès suspendu pour cet employeur. Les autres affiliations du compte ne sont pas modifiées.'
      : 'Accès réactivé pour cet employeur.')
    await load()
    setBusy(false)
  }

  async function inviteMember(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { data, error: invokeError } = await createClient().functions.invoke('manage-organization-member', {
        body: {
          organization_id: organizationId,
          email: email.trim(),
          role,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
        },
      })
      if (invokeError) {
        let detail = invokeError.message
        try {
          const response = await invokeError.context?.json()
          detail = response?.error || detail
        } catch {}
        throw new Error(detail || 'La fonction de gestion des membres est indisponible.')
      }
      if (data?.error) throw new Error(data.error)
      setMessage(data?.message || 'Utilisateur rattaché à l’employeur.')
      setInviteOpen(false)
      setEmail('')
      setFirstName('')
      setLastName('')
      setRole('learner')
      await load()
    } catch (inviteError) {
      setError(errorMessage(inviteError))
    } finally {
      setBusy(false)
    }
  }

  async function changeOrganization(nextId) {
    setOrganizationId(nextId)
    const target = organizations.find(org => org.id === nextId)
    setOrganizationName(target?.name || '')
    setLoading(true)
    setError('')
    try {
      await loadMembers(createClient(), nextId)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Shell active="members">
      <div className="top">
        <div>
          <div className="eyebrow">ADMINISTRATION DES ACCÈS</div>
          <h1>Membres et utilisateurs</h1>
          <p className="muted">Gérez les comptes rattachés à un espace employeur.</p>
        </div>
        {authorized && <button className="btn" onClick={() => setInviteOpen(value => !value)}>
          + Inviter un utilisateur
        </button>}
      </div>

      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="success" role="status">{message}</div>}

      {authorized && (
        <>
          <section className="card">
            <div className="form-grid">
              <label>
                Espace employeur
                <select
                  value={organizationId}
                  disabled={!platformAdmin || busy}
                  onChange={event => changeOrganization(event.target.value)}
                >
                  {organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
                </select>
              </label>
              <div>
                <div className="muted small">Périmètre</div>
                <b>{platformAdmin ? 'Vision transversale IFAP' : 'Votre organisation uniquement'}</b>
              </div>
            </div>
          </section>

          {inviteOpen && (
            <form className="card form-grid" onSubmit={inviteMember}>
              <div>
                <h2>Inviter ou rattacher un utilisateur</h2>
                <p className="muted small">
                  Un nouveau compte reçoit une invitation. Un compte existant est rattaché sans changer ses identifiants.
                </p>
              </div>
              <label>
                Adresse email
                <input type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="prenom.nom@collectivite.nc" />
              </label>
              <label>
                Rôle dans cet espace
                <select value={role} onChange={event => setRole(event.target.value)}>
                  {platformAdmin && <option value="platform_admin">Administration centrale</option>}
                  {ROLE_OPTIONS.map(option => <option key={option} value={option}>{ROLE_LABELS[option]}</option>)}
                </select>
              </label>
              {role === 'learner' && (
                <>
                  <label>Prénom<input required maxLength={100} value={firstName} onChange={event => setFirstName(event.target.value)} /></label>
                  <label>Nom<input required maxLength={100} value={lastName} onChange={event => setLastName(event.target.value)} /></label>
                </>
              )}
              <div className="form-actions">
                <button className="btn" type="submit" disabled={busy || !email.trim()}>
                  {busy ? 'Traitement…' : 'Envoyer l’invitation'}
                </button>
                <button className="btn secondary" type="button" disabled={busy} onClick={() => setInviteOpen(false)}>Annuler</button>
              </div>
            </form>
          )}

          <section className="card flush">
            <div className="section-head" style={{padding:'18px 20px'}}>
              <div>
                <h2>{organizationName || 'Utilisateurs'}</h2>
                <p className="muted small">La suspension retire les droits dans cet espace uniquement.</p>
              </div>
              <span className="badge">{rows.length} membre(s)</span>
            </div>
            {loading ? <div className="empty">Chargement des membres…</div> : rows.length === 0 ? (
              <div className="empty">Aucun utilisateur rattaché à cet employeur.</div>
            ) : (
              <table className="table">
                <thead><tr><th>Utilisateur</th><th>Email / identifiant</th><th>Rôle</th><th>État</th><th>Action</th></tr></thead>
                <tbody>
                  {rows.map(member => (
                    <tr key={member.id}>
                      <td><b>{member.profile ? `${member.profile.first_name} ${member.profile.last_name}` : 'Compte utilisateur'}</b></td>
                      <td>{member.profile?.email || member.user_id}</td>
                      <td>
                        <select
                          aria-label={`Rôle de ${member.profile?.email || member.user_id}`}
                          value={member.role}
                          disabled={busy || member.role === 'platform_admin' && !platformAdmin}
                          onChange={event => changeRole(member, event.target.value)}
                        >
                          {platformAdmin && <option value="platform_admin">Administration centrale</option>}
                          {ROLE_OPTIONS.map(option => <option key={option} value={option}>{ROLE_LABELS[option]}</option>)}
                        </select>
                      </td>
                      <td><span className="badge">{member.is_active ? 'Actif' : 'Suspendu'}</span></td>
                      <td>
                        <button
                          type="button"
                          className="btn secondary small-btn"
                          disabled={busy || member.role === 'platform_admin' && !platformAdmin}
                          onClick={() => toggleMember(member)}
                        >
                          {member.is_active ? 'Suspendre' : 'Réactiver'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </Shell>
  )
}
