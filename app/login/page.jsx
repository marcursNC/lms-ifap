'use client'

import { useEffect, useState } from 'react'
import { createClient } from '../../lib/supabase-browser'
import { loginTarget } from '../../lib/safe-path.mjs'
import Link from 'next/link'
import { tenantPath, tenantSlugFromPath } from '../../lib/tenant-path.mjs'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [branding, setBranding] = useState(null)

  useEffect(() => {
    const slug = tenantSlugFromPath(window.location.pathname)
    if (!slug) return
    let active = true
    const supabase = createClient()
    ;(async () => {
      const { data: site } = await supabase.from('organization_sites')
        .select('organization_id').eq('slug', slug).eq('is_active', true).maybeSingle()
      if (!site) return
      const { data: brand } = await supabase.from('organization_branding')
        .select('display_name,welcome_text,logo_path,background_path,primary_color,secondary_color')
        .eq('organization_id', site.organization_id).maybeSingle()
      if (!active || !brand) return
      const logoUrl = brand.logo_path ? supabase.storage.from('organization-branding').getPublicUrl(brand.logo_path).data.publicUrl : null
      const backgroundUrl = brand.background_path ? supabase.storage.from('organization-branding').getPublicUrl(brand.background_path).data.publicUrl : null
      setBranding({ ...brand, logoUrl, backgroundUrl })
    })()
    return () => { active = false }
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)

    try {
      const { error: authError } = await createClient().auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (authError) {
        setError(
          authError.status === 400
            ? 'Adresse e-mail ou mot de passe incorrect. Si c’est votre première connexion, votre compte doit d’abord recevoir un mot de passe.'
            : 'La connexion est momentanément impossible. Réessayez dans quelques instants.'
        )
        return
      }

      window.location.assign(tenantPath(loginTarget(window.location.search, window.location.origin), window.location.pathname))
    } catch {
      setError('Impossible de joindre le service de connexion. Vérifiez votre connexion puis réessayez.')
    } finally {
      setLoading(false)
    }
  }

  const loginStyle = {
    '--tenant-primary': branding?.primary_color || '#00747A',
    '--tenant-secondary': branding?.secondary_color || '#00585C',
    ...(branding?.backgroundUrl ? {
      backgroundImage: `linear-gradient(120deg, rgba(10, 30, 48, .62), rgba(10, 30, 48, .28)), url("${branding.backgroundUrl}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    } : {}),
  }

  return (
    <main className="login-page" style={loginStyle}>
      <section className="login-card">
        <div className="login-brand">{branding?.logoUrl ? <img src={branding.logoUrl} alt={`Logo ${branding.display_name || 'employeur'}`} style={{ maxWidth: 190, maxHeight: 72, objectFit: 'contain' }} /> : <><b>{branding?.display_name || 'IFAP'}</b><span>Formation</span></>}</div>
        <div className="login-body">
        <h1>Connexion</h1>
        <p>{branding?.welcome_text || 'Accédez à votre espace de formation avec votre adresse e-mail et votre mot de passe.'}</p>

        <form onSubmit={submit}>
          <label>
            E-mail professionnel
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="vous@collectivite.nc"
            />
          </label>

          <label>
            Mot de passe
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Votre mot de passe"
            />
          </label>

          {error && <div className="error" role="alert">{error}</div>}

          <button type="submit" className="btn" style={{ backgroundColor: branding?.primary_color || undefined, borderColor: branding?.primary_color || undefined }} disabled={loading}>
            {loading ? 'Connexion en cours…' : 'Se connecter'}
          </button>
        </form>

        <p className="registration-foot">Vous n’avez pas encore de compte ? <Link className="text-link" href={tenantPath('/register', window.location.pathname)}>Créer mon compte</Link></p>
        <p className="muted small" style={{ marginTop: 18 }}>
          Vous n’avez pas encore de mot de passe ou vous l’avez oublié ? Contactez l’administrateur de votre organisation.
        </p>
        </div>
      </section>
    </main>
  )
}
