'use client'

import { useEffect, useState } from 'react'
import Shell from '../../../components/Shell'
import { createClient } from '../../../lib/supabase-browser'

const KINDS = [
  { value: 'collectivite', label: 'Collectivité' },
  { value: 'organisme', label: 'Organisme' },
  { value: 'ifap', label: 'IFAP' },
]

function slugify(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
}

export default function OrganizationAdministration() {
  const [rows, setRows] = useState([])
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [kind, setKind] = useState('collectivite')
  const [displayName, setDisplayName] = useState('')
  const [displayNameTouched, setDisplayNameTouched] = useState(false)
  const [slugTouched, setSlugTouched] = useState(false)
  const [loading, setLoading] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [adminTarget, setAdminTarget] = useState(null)
  const [adminEmail, setAdminEmail] = useState('')
  const [adminBusy, setAdminBusy] = useState(false)

  async function load() {
    const supabase = createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      setError('Vous devez être connecté avec un compte administrateur de plateforme.')
      setLoading(false)
      return
    }

    const { data: userMemberships, error: membershipError } = await supabase
      .from('organization_members').select('role,is_active').eq('user_id', user.id).eq('is_active', true)
    if (membershipError) {
      setError(membershipError.message)
      setLoading(false)
      return
    }
    if (!(userMemberships || []).some(row => row.role === 'platform_admin')) {
      setError('Accès réservé à l’administration centrale IFAP (platform_admin).')
      setLoading(false)
      return
    }
    setAuthorized(true)

    const [{ data: organizations, error: orgError }, { data: sites, error: sitesError }, { data: brands, error: brandsError }, { data: memberships, error: membersError }] = await Promise.all([
      supabase.from('organizations').select('id,name,kind,created_at').order('name'),
      supabase.from('organization_sites').select('organization_id,slug,is_active,initial_admin_assigned_at'),
      supabase.from('organization_branding').select('organization_id,display_name'),
      supabase.from('organization_members').select('organization_id,role').eq('is_active', true),
    ])
    if (orgError || sitesError || brandsError || membersError) {
      setError((orgError || sitesError || brandsError || membersError).message)
    } else {
      const siteByOrg = new Map((sites || []).map(row => [row.organization_id, row]))
      const brandByOrg = new Map((brands || []).map(row => [row.organization_id, row]))
      setRows((organizations || []).map(org => ({
        ...org,
        site: siteByOrg.get(org.id) || null,
        branding: brandByOrg.get(org.id) || null,
        hasOrgAdmin: (memberships || []).some(member => member.organization_id === org.id && member.role === 'org_admin'),
      })))
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  function updateName(value) {
    setName(value)
    if (!displayNameTouched) setDisplayName(value)
    if (!slugTouched) setSlug(slugify(value))
  }

  async function createOrganization(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const { data, error: createError } = await createClient().rpc('provision_organization', {
        p_name: name.trim(),
        p_kind: kind,
        p_slug: slug.trim(),
        p_display_name: displayName.trim() || name.trim(),
      })
      if (createError) throw createError
      setMessage('Espace employeur créé. Son URL et son identité visuelle sont initialisées.')
      setName('')
      setSlug('')
      setDisplayName('')
      setDisplayNameTouched(false)
      setKind('collectivite')
      setSlugTouched(false)
      await load()
    } catch (createError) {
      setError(createError.message || 'La création de l’espace a échoué.')
    } finally {
      setBusy(false)
    }
  }

  async function inviteInitialAdmin(event) {
    event.preventDefault()
    if (!adminTarget) return
    setError('')
    setMessage('')
    setAdminBusy(true)
    try {
      const { data, error: invokeError } = await createClient().functions.invoke('invite-initial-org-admin', {
        body: { organization_id: adminTarget.id, email: adminEmail.trim() },
      })
      if (invokeError) {
        let detail = invokeError.message
        try {
          const response = await invokeError.context?.json()
          detail = response?.error || detail
        } catch {}
        throw new Error(detail || 'La fonction d’invitation est indisponible.')
      }
      if (data?.error) throw new Error(data.error)
      setMessage(data?.message || 'Le premier administrateur a été désigné.')
      setAdminTarget(null)
      setAdminEmail('')
      await load()
    } catch (inviteError) {
      setError(inviteError.message || 'L’invitation du premier administrateur a échoué.')
    } finally {
      setAdminBusy(false)
    }
  }

  async function toggleSite(row) {
    if (!row.site) {
      setError('Cet employeur ne possède pas encore de configuration URL. La migration de provisionnement doit être appliquée.')
      return
    }
    setError('')
    setMessage('')
    setBusy(true)
    const { error: updateError } = await createClient().from('organization_sites')
      .update({ is_active: !row.site.is_active, updated_at: new Date().toISOString() })
      .eq('organization_id', row.id)
    if (updateError) setError(updateError.message)
    else setMessage(`Espace ${row.site.is_active ? 'suspendu' : 'réactivé'}.`)
    await load()
    setBusy(false)
  }

  return <Shell active="organizations">
    <div className="top">
      <div>
        <div className="eyebrow">ADMINISTRATION CENTRALE</div>
        <h1>Gestion des employeurs</h1>
        <p className="muted">Provisionnez les espaces de formation et pilotez leur accès.</p>
      </div>
    </div>

    {error && <div className="error" role="alert">{error}</div>}
    {message && <div className="success" role="status">{message}</div>}

    {authorized && <>
      <form className="card" onSubmit={createOrganization}>
        <h2>Créer un espace employeur</h2>
        <p className="muted small">La création génère en une seule opération l’organisation, son URL et son identité visuelle initiale.</p>
        <div className="form-grid">
          <label>Nom de l’employeur
            <input required minLength={2} maxLength={150} value={name} onChange={e => updateName(e.target.value)} placeholder="Ex. Province Sud"/>
          </label>
          <label>Type d’organisation
            <select value={kind} onChange={e => setKind(e.target.value)}>
              {KINDS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label>Adresse de l’espace (slug)
            <input required minLength={2} maxLength={50} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={e => { setSlug(e.target.value); setSlugTouched(true) }} placeholder="province-sud"/>
            <span className="muted small">URL : /espace/{slug || 'votre-espace'}</span>
          </label>
          <label>Nom affiché dans la plateforme
            <input maxLength={100} value={displayName} onChange={e => { setDisplayName(e.target.value); setDisplayNameTouched(true) }} placeholder="Nom public de l’espace"/>
          </label>
          <div className="form-actions">
            <button className="btn" type="submit" disabled={busy || !name.trim() || !slug.trim()}>
              {busy ? 'Création…' : 'Créer l’espace employeur'}
            </button>
          </div>
        </div>
      </form>

      <section className="card flush">
        <div className="section-head" style={{padding:'18px 20px'}}>
          <div><h2>Employeurs enregistrés</h2><p className="muted small">Les administrateurs d’employeur ne voient et ne gèrent que leur propre espace.</p></div>
          <span className="badge">{rows.length} organisation(s)</span>
        </div>
        {loading ? <div className="empty">Chargement des employeurs…</div> : rows.length === 0 ? <div className="empty">Aucune organisation disponible.</div> :
          <table className="table">
            <thead><tr><th>Employeur</th><th>Type</th><th>Adresse</th><th>Identité visuelle</th><th>Administrateur</th><th>État</th><th>Action</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}>
              <td><b>{row.name}</b></td>
              <td>{KINDS.find(item => item.value === row.kind)?.label || row.kind}</td>
              <td>{row.site ? <a className="text-link" href={`/espace/${row.site.slug}`} target="_blank" rel="noreferrer">/espace/{row.site.slug}</a> : 'À configurer'}</td>
              <td>{row.branding?.display_name || 'Non initialisée'}</td>
              <td>{row.hasOrgAdmin || row.site?.initial_admin_assigned_at ? 'Désigné' : 'À désigner'}</td>
              <td>{row.site ? <span className="badge">{row.site.is_active ? 'Actif' : 'Suspendu'}</span> : '—'}</td>
              <td><div className="actions-inline" style={{display:"flex",gap:8,flexWrap:"wrap"}}>{row.site?.is_active && !row.hasOrgAdmin && !row.site.initial_admin_assigned_at && <button type="button" className="btn secondary small-btn" disabled={busy || adminBusy} onClick={() => { setAdminTarget(row); setAdminEmail(''); setError('') }}>Désigner admin</button>}{row.site && <button type="button" className="btn secondary small-btn" disabled={busy || adminBusy} onClick={() => toggleSite(row)}>{row.site.is_active ? 'Suspendre' : 'Réactiver'}</button>}</div></td>
            </tr>)}</tbody>
          </table>}
      </section>

      {adminTarget && <form className="card" onSubmit={inviteInitialAdmin}>
        <h2>Premier administrateur — {adminTarget.name}</h2>
        <p className="muted small">Une invitation sera envoyée à cette adresse. Si le compte existe déjà, il sera rattaché à cet espace sans modifier ses identifiants.</p>
        <label>Adresse email du premier administrateur
          <input type="email" required maxLength={254} value={adminEmail} onChange={e => setAdminEmail(e.target.value)} placeholder="prenom.nom@collectivite.nc"/>
        </label>
        <div className="form-actions">
          <button className="btn" type="submit" disabled={adminBusy || !adminEmail.trim()}>{adminBusy ? 'Envoi…' : 'Envoyer l’invitation'}</button>
          <button className="btn secondary" type="button" disabled={adminBusy} onClick={() => setAdminTarget(null)}>Annuler</button>
        </div>
      </form>}
    </>}
  </Shell>
}
