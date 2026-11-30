'use client'

import { useEffect, useState } from 'react'
import Shell from '../../../components/Shell'
import { createClient } from '../../../lib/supabase-browser'
import { tenantPath, tenantSlugFromPath } from '../../../lib/tenant-path.mjs'

const BUCKET = 'organization-branding'
const MAX_BYTES = 3 * 1024 * 1024
const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export default function BrandingSettings() {
  const [organizationId, setOrganizationId] = useState(null)
  const [organizationName, setOrganizationName] = useState('')
  const [canEdit, setCanEdit] = useState(false)
  const [form, setForm] = useState({
    display_name: '', welcome_text: '', primary_color: '#1F4E79',
    secondary_color: '#2C7DA0', logo_path: null, background_path: null,
  })
  const [images, setImages] = useState({ logo: null, background: null })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    ;(async () => {
      const supabase = createClient()
      const slug = tenantSlugFromPath(window.location.pathname)
      if (!slug) {
        setError('Ouvrez ce réglage depuis l’espace URL de l’employeur concerné.')
        setLoading(false)
        return
      }

      const { data: site, error: siteError } = await supabase.from('organization_sites')
        .select('organization_id').eq('slug', slug).eq('is_active', true).maybeSingle()
      if (siteError || !site) {
        if (active) { setError('Espace employeur introuvable ou inactif.'); setLoading(false) }
        return
      }

      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        window.location.href = tenantPath('/login', window.location.pathname)
        return
      }

      const { data: memberships, error: memberError } = await supabase.from('organization_members')
        .select('organization_id,role').eq('user_id', user.id)
      if (memberError) {
        if (active) { setError(memberError.message); setLoading(false) }
        return
      }

      const membership = (memberships || []).find(x => x.organization_id === site.organization_id)
      const platformAdmin = (memberships || []).some(x => x.role === 'platform_admin')
      const allowed = membership?.role === 'org_admin' || platformAdmin
      if (!allowed) {
        if (active) { setError('Seuls les administrateurs de cet employeur peuvent modifier son identité visuelle.'); setLoading(false) }
        return
      }

      const [{ data: organization }, { data: branding, error: brandingError }] = await Promise.all([
        supabase.from('organizations').select('name').eq('id', site.organization_id).maybeSingle(),
        supabase.from('organization_branding').select('display_name,welcome_text,logo_path,background_path,primary_color,secondary_color')
          .eq('organization_id', site.organization_id).maybeSingle(),
      ])
      if (!active) return
      if (brandingError || !branding) {
        setError(brandingError?.message || 'Les paramètres de marque ne sont pas encore initialisés.')
        setLoading(false)
        return
      }

      const publicUrl = path => path ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null
      setOrganizationId(site.organization_id)
      setOrganizationName(organization?.name || '')
      setCanEdit(true)
      setForm(branding)
      setImages({ logo: publicUrl(branding.logo_path), background: publicUrl(branding.background_path) })
      setLoading(false)
    })()
    return () => { active = false }
  }, [])

  async function uploadImage(kind, file) {
    setError('')
    setMessage('')
    if (!file) return
    if (!MIME_EXT[file.type]) {
      setError('Format accepté : PNG, JPEG ou WebP.')
      return
    }
    if (file.size > MAX_BYTES) {
      setError('Chaque image doit peser 3 Mo maximum.')
      return
    }

    setBusy(true)
    try {
      const supabase = createClient()
      const path = `${organizationId}/${kind}-${Date.now()}.${MIME_EXT[file.type]}`
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
        contentType: file.type,
        upsert: false,
      })
      if (uploadError) throw uploadError
      const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
      const field = kind === 'logo' ? 'logo_path' : 'background_path'
      setForm(current => ({ ...current, [field]: path }))
      setImages(current => ({ ...current, [kind]: url }))
      setMessage(kind === 'logo' ? 'Logo chargé. Enregistrez pour publier.' : 'Image chargée. Enregistrez pour publier.')
    } catch (uploadError) {
      setError(uploadError.message || 'Le téléversement a échoué.')
    } finally {
      setBusy(false)
    }
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const { error: saveError } = await createClient().from('organization_branding')
        .update({ ...form, updated_at: new Date().toISOString() })
        .eq('organization_id', organizationId)
      if (saveError) throw saveError
      setMessage('Personnalisation enregistrée.')
    } catch (saveError) {
      setError(saveError.message || 'Enregistrement impossible.')
    } finally {
      setBusy(false)
    }
  }

  function drop(kind, event) {
    event.preventDefault()
    uploadImage(kind, event.dataTransfer.files?.[0])
  }

  const previewStyle = {
    '--tenant-primary': form.primary_color,
    '--tenant-secondary': form.secondary_color,
    backgroundColor: '#F2F5F7',
    ...(images.background ? {
      backgroundImage: `linear-gradient(120deg, rgba(10,30,48,.62), rgba(10,30,48,.25)), url("${images.background}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    } : {}),
  }

  return <Shell active="branding">
    <div className="top">
      <div>
        <div className="eyebrow">ESPACE EMPLOYEUR</div>
        <h1>Identité visuelle</h1>
        <p className="muted">Personnalisez l’apparence de votre plateforme de formation.</p>
      </div>
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    {message && <div className="success" role="status">{message}</div>}
    {loading ? <div className="card">Chargement des paramètres…</div> : canEdit && <>
      <form className="branding-layout" onSubmit={save}>
        <section className="card branding-form">
          <h2>Votre espace</h2>
          <p className="muted small">Organisation : {organizationName}</p>
          <label>Nom affiché
            <input maxLength={100} required value={form.display_name} onChange={e => setForm({ ...form, display_name: e.target.value })}/>
          </label>
          <label>Message d’accueil
            <textarea rows={3} maxLength={500} value={form.welcome_text || ''} onChange={e => setForm({ ...form, welcome_text: e.target.value })} placeholder="Bienvenue sur votre espace de formation."/>
          </label>
          <div className="branding-colors">
            <label>Couleur principale
              <input type="color" value={form.primary_color} onChange={e => setForm({ ...form, primary_color: e.target.value })}/>
            </label>
            <label>Couleur secondaire
              <input type="color" value={form.secondary_color} onChange={e => setForm({ ...form, secondary_color: e.target.value })}/>
            </label>
          </div>
          <h2>Logo</h2>
          <div className="branding-drop" onDragOver={e => e.preventDefault()} onDrop={e => drop('logo', e)}>
            {images.logo ? <img src={images.logo} alt="Aperçu du logo" className="branding-logo-preview"/> : <span>Aucun logo chargé</span>}
            <label className="btn secondary">
              Choisir ou déposer un logo
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={e => uploadImage('logo', e.target.files?.[0])}/>
            </label>
          </div>
          <h2>Image d’arrière-plan</h2>
          <div className="branding-drop" onDragOver={e => e.preventDefault()} onDrop={e => drop('background', e)}>
            {images.background ? <img src={images.background} alt="Aperçu de l’arrière-plan" className="branding-background-preview"/> : <span>Aucune image chargée (facultatif)</span>}
            <label className="btn secondary">
              Choisir ou déposer une image
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={e => uploadImage('background', e.target.files?.[0])}/>
            </label>
          </div>
          <p className="muted small">PNG, JPEG ou WebP · 3 Mo maximum par image.</p>
          <div className="actions">
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer la personnalisation'}</button>
          </div>
        </section>

        <aside className="branding-preview">
          <div className="section-head"><h2>Prévisualisation</h2><span className="badge">Aperçu</span></div>
          <div className="branding-preview-screen" style={previewStyle}>
            <div className="branding-preview-card">
              <div className="branding-preview-logo">
                {images.logo ? <img src={images.logo} alt="Logo"/> : <strong>{form.display_name || 'Votre organisation'}</strong>}
              </div>
              <h2>Bienvenue</h2>
              <p>{form.welcome_text || 'Votre message d’accueil apparaîtra ici.'}</p>
              <div className="branding-preview-field">Adresse e-mail professionnelle</div>
              <div className="branding-preview-field">Mot de passe</div>
              <div className="branding-preview-button" style={{ background: form.primary_color }}>Se connecter</div>
            </div>
          </div>
          <p className="muted small">L’aperçu illustre la page de connexion. Les couleurs seront également utilisées dans la navigation et les boutons de l’espace.</p>
        </aside>
      </form>
    </>}
  </Shell>
}
