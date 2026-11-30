'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Shell from '../../components/Shell'
import { createClient } from '../../lib/supabase-browser'

export default function RegistrationsPage() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function load() {
    setError('')
    const { data, error: queryError } = await createClient()
      .from('organization_registration_requests')
      .select('id,organization_id,user_id,first_name,last_name,email,job_title,department,status,created_at,organizations(name)')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
    if (queryError) setError(queryError.message)
    else setRows(data || [])
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  async function review(id, approve) {
    setBusy(id)
    setError('')
    setMessage('')
    const { error: reviewError } = await createClient().rpc('review_organization_registration', {
      p_request_id: id,
      p_approve: approve,
    })
    if (reviewError) setError(reviewError.message)
    else {
      setMessage(approve ? 'Rattachement validé.' : 'Demande refusée.')
      await load()
    }
    setBusy('')
  }

  return <Shell active="registrations">
    <div className="top"><div><h1>Demandes de rattachement</h1><p className="muted">Valide les inscriptions des agents à ton organisation.</p></div></div>
    {error && <div className="error" role="alert">{error}</div>}
    {message && <div className="success" role="status">{message}</div>}
    <section className="card">
      {loading ? <p>Chargement des demandes…</p> : rows.length ? (
        <div className="registration-list">
          {rows.map(row => <article className="registration-row" key={row.id}>
            <div className="registration-person">
              <b>{row.first_name} {row.last_name}</b>
              <span>{row.email}</span>
              <span>{row.organizations?.name || 'Employeur'}</span>
              {(row.job_title || row.department) && <small>{[row.job_title, row.department].filter(Boolean).join(' · ')}</small>}
              <small>Demande du {new Date(row.created_at).toLocaleDateString('fr-FR')}</small>
            </div>
            <div className="actions">
              <button className="btn" disabled={busy === row.id} onClick={() => review(row.id, true)}>{busy === row.id ? 'Traitement…' : 'Valider'}</button>
              <button className="btn secondary" disabled={busy === row.id} onClick={() => review(row.id, false)}>Refuser</button>
            </div>
          </article>)}
        </div>
      ) : <div className="empty">Aucune demande en attente.</div>}
    </section>
    <p className="muted small"><Link className="text-link" href="/">Retour au pilotage</Link></p>
  </Shell>
}
