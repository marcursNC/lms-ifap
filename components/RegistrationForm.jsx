'use client'

import { useEffect, useState } from 'react'
import Link from './TenantLink'
import { tenantPath } from '../lib/tenant-path.mjs'
import { createClient } from '../lib/supabase-browser'

export default function RegistrationForm({ employerSlug = null }) {
  const [organizations, setOrganizations] = useState([])
  const [organizationId, setOrganizationId] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [existingUser, setExistingUser] = useState(null)
  const [password, setPassword] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [department, setDepartment] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('error') === 'registration') {
      setError("Nous n'avons pas pu finaliser votre rattachement. Contactez l'administrateur de votre employeur.")
    }
  }, [])

  useEffect(() => {
    let alive = true
    async function load() {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (alive && user) {
        setExistingUser(user)
        setEmail(user.email || '')
        setFirstName(user.user_metadata?.first_name || '')
        setLastName(user.user_metadata?.last_name || '')
      }
      const { data, error: loadError } = await supabase
        .from('registration_organizations')
        .select('id,name,slug')
        .order('name')
      if (!alive) return
      if (loadError) setError("Impossible de charger la liste des employeurs. Réessayez plus tard.")
      else {
        setOrganizations(data || [])
        const selected = employerSlug ? (data || []).find(x => x.slug === employerSlug) : null
        if (employerSlug && !selected) setError("Ce portail employeur n'existe pas ou les inscriptions y sont fermées.")
        setOrganizationId(selected?.id || (employerSlug ? '' : data?.[0]?.id || ''))
      }
      setLoading(false)
    }
    load()
    return () => { alive = false }
  }, [employerSlug])

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const supabase = createClient()
      if (existingUser) {
        const { data: status, error: requestError } = await supabase.rpc('submit_organization_registration', {
          p_organization_id: organizationId,
          p_first_name: firstName.trim(),
          p_last_name: lastName.trim(),
          p_job_title: jobTitle.trim() || null,
          p_department: department.trim() || null,
        })
        if (requestError) throw requestError
        let tenantContext = window.location.pathname
        if (!tenantContext.startsWith('/espace/')) {
          const { data: site } = await supabase.from('organization_sites')
            .select('slug').eq('organization_id', organizationId).eq('is_active', true).maybeSingle()
          if (site?.slug) tenantContext = `/espace/${site.slug}`
        }
        window.location.assign(tenantPath(status === 'approved' ? '/learner' : '/inscription-en-attente', tenantContext))
        return
      }

      const redirectTo = new URL(tenantPath('/auth/callback?next=/inscription-en-attente', window.location.pathname), window.location.origin).toString()
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          emailRedirectTo: redirectTo,
          data: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            organization_id: organizationId,
            job_title: jobTitle.trim(),
            department: department.trim(),
          },
        },
      })
      if (signupError) throw signupError

      // Si la confirmation e-mail est désactivée, la session existe immédiatement.
      if (data.session) {
        const { data: status, error: requestError } = await supabase.rpc('submit_organization_registration', {
          p_organization_id: organizationId,
          p_first_name: firstName.trim(),
          p_last_name: lastName.trim(),
          p_job_title: jobTitle.trim() || null,
          p_department: department.trim() || null,
        })
        if (requestError) throw requestError
        let tenantContext = window.location.pathname
        if (!tenantContext.startsWith('/espace/')) {
          const { data: site } = await supabase.from('organization_sites')
            .select('slug').eq('organization_id', organizationId).eq('is_active', true).maybeSingle()
          if (site?.slug) tenantContext = `/espace/${site.slug}`
        }
        window.location.assign(tenantPath(status === 'approved' ? '/learner' : '/inscription-en-attente', tenantContext))
        return
      }

      setMessage("Votre compte a été créé. Consultez votre messagerie pour confirmer votre adresse e-mail ; votre demande de rattachement sera ensuite transmise à l'employeur.")
      setPassword('')
    } catch (err) {
      setError(err?.message || "L'inscription n'a pas pu aboutir. Vérifiez les informations saisies.")
    } finally {
      setBusy(false)
    }
  }

  const fixedEmployer = Boolean(employerSlug)
  return (
    <main className="login-page">
      <section className="login-card registration-card">
        <div className="login-brand"><b>IFAP</b><span>Formation</span></div>
        <div className="login-body">
          <h1>{existingUser ? 'Rejoindre un employeur' : 'Créer mon compte'}</h1>
          <p>{existingUser ? 'Votre compte agent existe déjà. Demandez simplement votre rattachement à ce nouvel employeur.' : fixedEmployer ? "Créez votre compte pour accéder à l'espace formation de votre employeur." : "Créez votre compte personnel pour accéder aux formations proposées par votre employeur."}</p>
          {error && <div className="error" role="alert">{error}</div>}
          {!loading && !error && !organizations.length && <div className="notice" role="status">Aucun employeur n’a encore ouvert les inscriptions en ligne. Contactez votre service formation ou l’administrateur de votre collectivité.</div>}
          {message ? (
            <div className="success" role="status">
              {message}
              <p><Link className="text-link" href="/login">Retour à la connexion</Link></p>
            </div>
          ) : (
            <form onSubmit={submit}>
              <label>Employeur
                {fixedEmployer ? (
                  <input value={organizations.find(x => x.id === organizationId)?.name || (loading ? 'Chargement…' : '')} readOnly />
                ) : (
                  <select required value={organizationId} onChange={e => setOrganizationId(e.target.value)} disabled={loading || !organizations.length}>
                    <option value="">Choisir mon employeur</option>
                    {organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
                  </select>
                )}
              </label>
              <div className="registration-grid">
                <label>Prénom<input required maxLength={100} autoComplete="given-name" value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
                <label>Nom<input required maxLength={100} autoComplete="family-name" value={lastName} onChange={e => setLastName(e.target.value)} /></label>
              </div>
              <label>Adresse e-mail professionnelle<input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@collectivite.nc" readOnly={Boolean(existingUser)} /></label>
              {!existingUser && <label>Mot de passe<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}
              <div className="registration-grid">
                <label>Fonction (facultatif)<input maxLength={150} value={jobTitle} onChange={e => setJobTitle(e.target.value)} /></label>
                <label>Service (facultatif)<input maxLength={150} value={department} onChange={e => setDepartment(e.target.value)} /></label>
              </div>
              <p className="muted small">{existingUser ? 'Votre rattachement sera soumis à validation par l’employeur. Votre compte et votre historique sont conservés.' : 'Après confirmation de votre adresse e-mail, votre rattachement à l’employeur sera soumis à validation. Aucun droit d’administration n’est attribué lors de l’inscription.'}</p>
              <button className="btn" type="submit" disabled={busy || loading || !organizationId}>{busy ? 'Traitement…' : existingUser ? 'Demander le rattachement' : 'Créer mon compte'}</button>
            </form>
          )}
          <p className="muted small registration-foot">{existingUser ? 'Votre compte sera conservé : seule une nouvelle affiliation sera créée.' : <>Vous avez déjà un compte ? <Link className="text-link" href="/login">Se connecter</Link></>}</p>
        </div>
      </section>
    </main>
  )
}
