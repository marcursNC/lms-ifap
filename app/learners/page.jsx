'use client'

import { useEffect, useMemo, useState } from 'react'
import Shell from '../../components/Shell'
import { createClient } from '../../lib/supabase-browser'

const EMPTY_FORM = {
  first_name: '', last_name: '', email: '', external_reference: '',
  job_title: '', department: '', phone: '',
}

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_')
}

function parseCsv(text) {
  const source = String(text || '').replace(/^\uFEFF/, '')
  const firstLine = source.split(/\r?\n/, 1)[0] || ''
  const counts = [',', ';', '\t'].map(delimiter => {
    let quoted = false
    let count = 0
    for (let i = 0; i < firstLine.length; i++) {
      if (firstLine[i] === '"') {
        if (quoted && firstLine[i + 1] === '"') i++
        else quoted = !quoted
      } else if (!quoted && firstLine[i] === delimiter) count++
    }
    return { delimiter, count }
  }).sort((a, b) => b.count - a.count)
  const delimiter = counts[0].delimiter
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (char === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && char === delimiter) {
      row.push(cell); cell = ''
    } else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && source[i + 1] === '\n') i++
      row.push(cell)
      if (row.some(value => value.trim() !== '')) rows.push(row)
      row = []; cell = ''
    } else {
      cell += char
    }
  }
  if (quoted) throw new Error('Le fichier CSV contient un guillemet non refermé.')
  row.push(cell)
  if (row.some(value => value.trim() !== '')) rows.push(row)
  if (rows.length < 2) throw new Error('Le fichier doit contenir une ligne d’en-tête et au moins un agent.')
  const headers = rows.shift().map(normalizeHeader)
  const aliases = {
    first_name: ['prenom', 'first_name', 'firstname'],
    last_name: ['nom', 'last_name', 'lastname'],
    email: ['email', 'courriel', 'adresse_email'],
    external_reference: ['reference', 'reference_externe', 'external_reference', 'matricule'],
    job_title: ['fonction', 'poste', 'job_title'],
    department: ['service', 'direction', 'department'],
    phone: ['telephone', 'tel', 'phone'],
  }
  const indexes = {}
  for (const [field, names] of Object.entries(aliases)) {
    indexes[field] = headers.findIndex(header => names.includes(header))
  }
  if (indexes.first_name < 0 || indexes.last_name < 0) {
    throw new Error('Colonnes obligatoires manquantes : Prenom et Nom.')
  }
  const records = rows.map((values, index) => {
    const get = field => indexes[field] < 0 ? '' : String(values[indexes[field]] || '').trim()
    return {
      line: index + 2,
      first_name: get('first_name'),
      last_name: get('last_name'),
      email: get('email').toLowerCase(),
      external_reference: get('external_reference'),
      job_title: get('job_title'),
      department: get('department'),
      phone: get('phone'),
    }
  })
  return records
}

function downloadTemplate() {
  const csv = '\uFEFFPrenom;Nom;Email;Matricule;Fonction;Service;Telephone\r\nMarie;Dupont;marie.dupont@example.nc;AGT001;Gestionnaire;Finances;'
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'modele-import-agents-ifap.csv'
  anchor.click()
  URL.revokeObjectURL(url)
}

export default function Learners() {
  const [rows, setRows] = useState([])
  const [orgs, setOrgs] = useState([])
  const [adminOrgIds, setAdminOrgIds] = useState([])
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [org, setOrg] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [importing, setImporting] = useState(false)
  const [importReport, setImportReport] = useState(null)

  async function load() {
    const s = createClient()
    const { data: { user } } = await s.auth.getUser()
    if (user) {
      const { data: memberships } = await s.from('organization_members')
        .select('organization_id,role').eq('user_id', user.id)
      setAdminOrgIds((memberships || []).filter(item => item.role === 'org_admin').map(item => item.organization_id))
      setIsPlatformAdmin((memberships || []).some(item => item.role === 'platform_admin'))
    }
    const [learnersResult, organizationsResult] = await Promise.all([
      s.from('learners')
        .select('id,organization_id,user_id,first_name,last_name,email,external_reference,job_title,department,phone,is_active,started_on,organizations(name)')
        .is('ended_on', null)
        .order('last_name'),
      s.from('organizations').select('id,name').order('name'),
    ])
    if (learnersResult.error || organizationsResult.error) {
      setError((learnersResult.error || organizationsResult.error).message)
    } else {
      setRows(learnersResult.data || [])
      setOrgs(organizationsResult.data || [])
      if (!org && organizationsResult.data?.length) setOrg(organizationsResult.data[0].id)
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  const visibleRows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('fr')
    return rows.filter(row => {
      if (org && row.organization_id !== org) return false
      if (statusFilter === 'active' && !row.is_active) return false
      if (statusFilter === 'inactive' && row.is_active) return false
      if (!needle) return true
      return [row.first_name, row.last_name, row.email, row.external_reference, row.job_title, row.department]
        .some(value => String(value || '').toLocaleLowerCase('fr').includes(needle))
    })
  }, [rows, org, search, statusFilter])

  function setField(field, value) {
    setForm(current => ({ ...current, [field]: value }))
  }

  async function createLearner(event) {
    event.preventDefault()
    if (!org) return
    setBusy(true); setError(''); setMessage('')
    const { error: insertError } = await createClient().from('learners').insert({
      organization_id: org,
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim().toLowerCase() || null,
      external_reference: form.external_reference.trim() || null,
      job_title: form.job_title.trim() || null,
      department: form.department.trim() || null,
      phone: form.phone.trim() || null,
      is_active: true,
    })
    if (insertError) setError(insertError.message)
    else {
      setMessage('Fiche agent créée. Si un compte est créé avec cette adresse e-mail, il pourra être rattaché à cette fiche après confirmation.')
      setForm(EMPTY_FORM); setOpen(false); await load()
    }
    setBusy(false)
  }

  function startEdit(row) {
    setEditing({
      id: row.id,
      first_name: row.first_name || '',
      last_name: row.last_name || '',
      email: row.email || '',
      external_reference: row.external_reference || '',
      job_title: row.job_title || '',
      department: row.department || '',
      phone: row.phone || '',
    })
    setError(''); setMessage('')
  }

  async function saveEdit(event) {
    event.preventDefault()
    if (!editing) return
    setBusyId(editing.id); setError(''); setMessage('')
    const values = {
      first_name: editing.first_name.trim(),
      last_name: editing.last_name.trim(),
      external_reference: editing.external_reference.trim() || null,
      job_title: editing.job_title.trim() || null,
      department: editing.department.trim() || null,
      phone: editing.phone.trim() || null,
    }
    if (!rows.find(row => row.id === editing.id)?.user_id) values.email = editing.email.trim().toLowerCase() || null
    const { error: updateError } = await createClient().from('learners').update(values).eq('id', editing.id)
    if (updateError) setError(updateError.message)
    else { setMessage('Fiche agent mise à jour.'); setEditing(null); await load() }
    setBusyId('')
  }

  async function endAffiliation(row) {
    const confirmed = window.confirm(
      `Terminer définitivement l’affiliation de ${row.first_name} ${row.last_name} chez ${row.organizations?.name || 'cet employeur'} ? Son compte et son historique de formation seront conservés. Il pourra être rattaché à un autre employeur plus tard.`
    )
    if (!confirmed) return
    setBusyId(row.id); setError(''); setMessage('')
    const { error: endError } = await createClient().rpc('end_organization_affiliation', {
      p_learner_id: row.id,
    })
    if (endError) setError(endError.message)
    else { setMessage('Affiliation terminée. Le compte et l’historique sont conservés.'); await load() }
    setBusyId('')
  }

  async function toggleActive(row) {
    const next = !row.is_active
    const confirmed = window.confirm(next
      ? `Réactiver la fiche de ${row.first_name} ${row.last_name} dans cet employeur ?`
      : `Désactiver la fiche de ${row.first_name} ${row.last_name} ? Ses accès aux formations de cet employeur seront suspendus, sans supprimer son compte ni son historique.`)
    if (!confirmed) return
    setBusyId(row.id); setError(''); setMessage('')
    const { error: updateError } = await createClient().from('learners').update({ is_active: next }).eq('id', row.id)
    if (updateError) setError(updateError.message)
    else { setMessage(next ? 'Fiche agent réactivée.' : 'Fiche agent désactivée.'); await load() }
    setBusyId('')
  }

  async function importCsv(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !org) return
    setImporting(true); setError(''); setMessage(''); setImportReport(null)
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Le fichier dépasse la limite de 2 Mo.')
      const records = parseCsv(await file.text())
      if (records.length > 1000) throw new Error('Limite de 1 000 agents par import. Découpe le fichier en plusieurs lots.')
      const existing = rows.filter(row => row.organization_id === org)
      const emails = new Set(existing.map(row => String(row.email || '').toLowerCase()).filter(Boolean))
      const references = new Set(existing.map(row => String(row.external_reference || '').toLowerCase()).filter(Boolean))
      let created = 0, skipped = 0
      const failures = []
      if (!window.confirm(`Importer ${records.length} ligne(s) dans l’employeur sélectionné ? Les doublons seront ignorés et les erreurs détaillées après traitement.`)) {
        setImporting(false)
        return
      }
      for (const record of records) {
        if (!record.first_name || !record.last_name || record.first_name.length > 100 || record.last_name.length > 100) {
          failures.push(`Ligne ${record.line} : prénom et nom obligatoires (100 caractères maximum).`); continue
        }
        if (record.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) {
          failures.push(`Ligne ${record.line} : adresse e-mail invalide.`); continue
        }
        if (!record.email && !record.external_reference) {
          failures.push(`Ligne ${record.line} : renseigne un e-mail ou un matricule pour éviter les doublons.`); continue
        }
        if (record.email && emails.has(record.email)) { skipped++; continue }
        if (record.external_reference && references.has(record.external_reference.toLowerCase())) { skipped++; continue }
        const { error: insertError } = await createClient().from('learners').insert({
          organization_id: org,
          first_name: record.first_name,
          last_name: record.last_name,
          email: record.email || null,
          external_reference: record.external_reference || null,
          job_title: record.job_title || null,
          department: record.department || null,
          phone: record.phone || null,
          is_active: true,
        })
        if (insertError) {
          failures.push(`Ligne ${record.line} : ${insertError.message}`)
        } else {
          created++
          if (record.email) emails.add(record.email)
          if (record.external_reference) references.add(record.external_reference.toLowerCase())
        }
      }
      setImportReport({ created, skipped, failures })
      setMessage(`Import terminé : ${created} fiche(s) créée(s), ${skipped} doublon(s) ignoré(s), ${failures.length} erreur(s).`)
      await load()
    } catch (parseError) {
      setError(parseError.message || 'Impossible de lire ce fichier CSV.')
    }
    setImporting(false)
  }

  return (
    <Shell active="learners">
      <div className="top">
        <div>
          <div className="eyebrow">POPULATION</div>
          <h1>Gestion des agents</h1>
          <div className="muted">Comptes, fiches employeur et affiliations actives dans votre périmètre</div>
        </div>
        <button className="btn" type="button" onClick={() => { setOpen(value => !value); setEditing(null) }}>+ Nouvel agent</button>
      </div>

      {message && <div className="success" role="status">{message}</div>}
      {error && <div className="error" role="alert">{error}</div>}

      <section className="card import-panel">
        <div className="section-head">
          <div><h2>Importer une liste d’agents</h2><p className="muted">Ajoute les fiches employeur depuis un fichier CSV, sans créer de comptes Auth ni envoyer de mot de passe.</p></div>
          <button className="btn secondary" type="button" onClick={downloadTemplate}>Télécharger le modèle CSV</button>
        </div>
        <div className="import-controls">
          <label className="file-control">Choisir un fichier CSV
            <input type="file" accept=".csv,text/csv" disabled={!org || importing} onChange={importCsv}/>
          </label>
          <span className="muted small">Colonnes : Prénom, Nom, Email, Matricule, Fonction, Service, Téléphone. Séparateur « ; » ou « , ».</span>
        </div>
        {importing && <p className="muted" role="status">Import en cours…</p>}
        {importReport && importReport.failures.length > 0 && (
          <details className="import-errors">
            <summary>Voir les {importReport.failures.length} ligne(s) à corriger</summary>
            <ul>{importReport.failures.map((failure, index) => <li key={index}>{failure}</li>)}</ul>
          </details>
        )}
      </section>

      {open && (
        <form className="card form-grid" onSubmit={createLearner}>
          <div className="section-head"><h2>Créer une fiche agent</h2><button type="button" className="btn secondary" onClick={() => setOpen(false)}>Fermer</button></div>
          <label>Employeur<select value={org} onChange={event => setOrg(event.target.value)} required><option value="">Choisir…</option>{orgs.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Prénom<input required maxLength={100} value={form.first_name} onChange={event => setField('first_name', event.target.value)}/></label>
          <label>Nom<input required maxLength={100} value={form.last_name} onChange={event => setField('last_name', event.target.value)}/></label>
          <label>Email<input type="email" value={form.email} onChange={event => setField('email', event.target.value)}/></label>
          <label>Matricule / référence<input value={form.external_reference} onChange={event => setField('external_reference', event.target.value)}/></label>
          <label>Fonction<input value={form.job_title} onChange={event => setField('job_title', event.target.value)}/></label>
          <label>Service<input value={form.department} onChange={event => setField('department', event.target.value)}/></label>
          <label>Téléphone<input value={form.phone} onChange={event => setField('phone', event.target.value)}/></label>
          <div className="form-actions"><button className="btn" disabled={busy || !org}>{busy ? 'Création…' : 'Créer la fiche agent'}</button></div>
        </form>
      )}

      <section className="card">
        <div className="section-head">
          <div><h2>Annuaire des agents</h2><p className="muted">{visibleRows.length} fiche(s) dans le filtre courant</p></div>
        </div>
        <div className="learner-filters">
          <label>Employeur<select value={org} onChange={event => setOrg(event.target.value)}><option value="">Tous les employeurs visibles</option>{orgs.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Rechercher<input type="search" placeholder="Nom, e-mail, matricule, service…" value={search} onChange={event => setSearch(event.target.value)}/></label>
          <label>Statut<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">Tous</option><option value="active">Actifs</option><option value="inactive">Inactifs</option></select></label>
        </div>
        <div className="learner-table-wrap">
          {loading ? <div className="empty">Chargement…</div> : visibleRows.length === 0 ? <div className="empty">Aucun agent dans ce périmètre.</div> : (
            <table className="table">
              <thead><tr><th>Agent</th><th>Employeur</th><th>Fonction / service</th><th>Compte</th><th>Statut</th><th>Actions</th></tr></thead>
              <tbody>{visibleRows.map(row => (
                <tr key={row.id}>
                  <td>
                    {editing?.id === row.id ? (
                      <form id={`edit-${row.id}`} onSubmit={saveEdit} className="inline-edit">
                        <input required maxLength={100} aria-label="Prénom" value={editing.first_name} onChange={event => setEditing(value => ({ ...value, first_name: event.target.value }))}/>
                        <input required maxLength={100} aria-label="Nom" value={editing.last_name} onChange={event => setEditing(value => ({ ...value, last_name: event.target.value }))}/>
                        <input type="email" aria-label="E-mail" disabled={Boolean(row.user_id)} value={editing.email} onChange={event => setEditing(value => ({ ...value, email: event.target.value }))}/>
                        <input aria-label="Matricule" placeholder="Matricule" value={editing.external_reference} onChange={event => setEditing(value => ({ ...value, external_reference: event.target.value }))}/>
                        <input aria-label="Fonction" placeholder="Fonction" value={editing.job_title} onChange={event => setEditing(value => ({ ...value, job_title: event.target.value }))}/>
                        <input aria-label="Service" placeholder="Service" value={editing.department} onChange={event => setEditing(value => ({ ...value, department: event.target.value }))}/>
                        <input aria-label="Téléphone" placeholder="Téléphone" value={editing.phone} onChange={event => setEditing(value => ({ ...value, phone: event.target.value }))}/>
                      </form>
                    ) : <><b>{row.first_name} {row.last_name}</b><div className="muted small">{row.email || 'Sans e-mail'}</div><div className="muted small">{row.external_reference || ''}</div></>}
                  </td>
                  <td>{row.organizations?.name || '—'}</td>
                  <td>{row.job_title || '—'}<div className="muted small">{row.department || ''}</div></td>
                  <td>{row.user_id ? <span className="badge">Compte lié</span> : <span className="muted small">Fiche sans compte</span>}</td>
                  <td><span className="badge">{row.is_active ? 'Actif' : 'Inactif'}</span></td>
                  <td>
                    <div className="actions learner-actions">
                      {editing?.id === row.id ? <>
                        <button className="btn" type="submit" form={`edit-${row.id}`} disabled={busyId === row.id}>Enregistrer</button>
                        <button className="btn secondary" type="button" onClick={() => setEditing(null)}>Annuler</button>
                      </> : <>
                        <button className="btn secondary" type="button" onClick={() => startEdit(row)}>Modifier</button>
                        <button className="btn secondary" type="button" disabled={busyId === row.id} onClick={() => toggleActive(row)}>{row.is_active ? 'Désactiver' : 'Réactiver'}</button>
                        {row.user_id && (isPlatformAdmin || adminOrgIds.includes(row.organization_id)) && (
                          <button className="btn danger" type="button" disabled={busyId === row.id} onClick={() => endAffiliation(row)}>Terminer l’affiliation</button>
                        )}
                      </>}
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </section>
      <p className="muted small">La désactivation suspend temporairement l’accès aux formations de cette affiliation. « Terminer l’affiliation » clôt la période d’emploi ; le compte et l’historique sont conservés et un rattachement ultérieur reste possible. Les fiches terminées restent conservées dans l’historique.</p>
    </Shell>
  )
}
