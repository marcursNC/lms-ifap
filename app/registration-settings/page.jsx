'use client'

import { useEffect, useState } from 'react'
import Link from '../../components/TenantLink'
import Shell from '../../components/Shell'
import { createClient } from '../../lib/supabase-browser'

export default function RegistrationSettingsPage() {
  const [organizations, setOrganizations] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let alive = true
    async function load() {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        if (alive) {
          setError('Connectez-vous pour accéder à ces paramètres.')
          setLoading(false)
        }
        return
      }
      const { data: memberships, error: membershipError } = await supabase
        .from('organization_members')
        .select('role,is_active')
        .eq('user_id', user.id)
        .eq('is_active', true)
      if (!alive) return
      const canManage = !membershipError && (memberships || []).some(item =>
        ['org_admin', 'platform_admin'].includes(item.role)
      )
      if (!canManage) {
        setError("Seuls les administrateurs peuvent accéder à ces paramètres.")
        setLoading(false)
        return
      }
      const { data, error: queryError } = await supabase
        .from('organizations')
        .select('id,name,slug,registration_enabled,registration_requires_approval')
        .order('name')
      if (!alive) return
      if (queryError) setError("Impossible de charger les paramètres des employeurs.")
      else setOrganizations(data || [])
      setLoading(false)
    }
    load()
    return () => { alive = false }
  }, [])

  async function save(organization, enabled, requiresApproval) {
    if (requiresApproval === false && organization.registration_requires_approval === true) {
      const confirmed = window.confirm(
        "L'approbation automatique rattache immédiatement chaque agent après confirmation de son e-mail, sans validation par un administrateur. Confirmer ce choix ?"
      )
      if (!confirmed) return
    }
    setBusy(organization.id)
    setError('')
    setMessage('')
    const { error: saveError } = await createClient().rpc('update_organization_registration_settings', {
      p_organization_id: organization.id,
      p_registration_enabled: enabled,
      p_registration_requires_approval: requiresApproval,
    })
    if (saveError) {
      setError(saveError.message || "Les paramètres n'ont pas pu être enregistrés.")
    } else {
      setOrganizations(current => current.map(item => item.id === organization.id
        ? { ...item, registration_enabled: enabled, registration_requires_approval: requiresApproval }
        : item))
      setMessage(`Paramètres enregistrés pour ${organization.name}.`)
    }
    setBusy('')
  }

  return (
    <Shell active="registration-settings">
      <div className="top">
        <div>
          <h1>Inscriptions en ligne</h1>
          <p className="muted">Ouvre ou ferme les inscriptions autonomes et choisis le mode de validation pour chaque employeur.</p>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="success" role="status">{message}</div>}
          <p className="notice">L’approbation automatique crée le rattachement dès la confirmation de l’adresse e-mail. Utilise-la uniquement si l’employeur a validé ce mode de fonctionnement.</p>
      <section className="card">
        {loading ? <p>Chargement des paramètres…</p> : organizations.length ? (
          <div className="registration-list">
            {organizations.map(organization => (
              <article className="registration-row" key={organization.id}>
                <div className="registration-person">
                  <b>{organization.name}</b>
                  <span>{organization.registration_enabled ? 'Inscriptions ouvertes' : 'Inscriptions fermées'}</span>
                  <small>{organization.registration_requires_approval ? 'Validation par un administrateur' : 'Approbation automatique'}</small>
                  {organization.registration_enabled && organization.slug && (
                    <small><Link className="text-link" href={`/espace/${organization.slug}/register`}>Voir le formulaire d’inscription</Link></small>
                  )}
                </div>
                <div className="registration-settings-controls">
                  <label>
                    <input
                      type="checkbox"
                      checked={organization.registration_enabled}
                      disabled={busy === organization.id}
                      onChange={event => save(organization, event.target.checked, organization.registration_requires_approval)}
                    />
                    Activer les inscriptions
                  </label>
                  <label>
                    Mode de validation
                    <select
                      value={organization.registration_requires_approval ? 'approval' : 'automatic'}
                      disabled={busy === organization.id}
                      onChange={event => save(organization, organization.registration_enabled, event.target.value === 'approval')}
                    >
                      <option value="approval">Validation obligatoire</option>
                      <option value="automatic">Approbation automatique</option>
                    </select>
                  </label>
                  {busy === organization.id && <small className="muted">Enregistrement…</small>}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty">Aucun employeur administrable n’est disponible pour ce compte.</div>
        )}
      </section>
      <p className="muted small">Par sécurité, les inscriptions sont fermées par défaut. Seuls les administrateurs de l’employeur concerné et les administrateurs IFAP peuvent modifier ces paramètres.</p>
    </Shell>
  )
}
