'use client'

import { useEffect, useState } from 'react'
import { createClient } from '../../../lib/supabase-browser'
import { formatDate, verificationState } from '../../../lib/attestation-rules.mjs'

const titles = {
  valid: 'Attestation authentique',
  revoked: 'Attestation révoquée',
  unknown: 'Aucune attestation trouvée',
  error: 'Vérification momentanément impossible',
}

export default function Verification({ token }) {
  const [result, setResult] = useState(null)

  useEffect(() => {
    createClient().rpc('verify_attestation', { p_token: token })
      .then(response => setResult(verificationState(response)))
      .catch(() => setResult({ state: 'error' }))
  }, [token])

  const a = result?.attestation
  return <main className="verify-page">
    <section className="card verify-card" aria-live="polite">
      <div className="eyebrow">VÉRIFICATION D’ATTESTATION</div>
      {!result ? <p>Vérification en cours…</p> : <>
        <h1 className={`verify-title verify-${result.state}`}>{titles[result.state]}</h1>
        {result.state === 'unknown' && <p>Cette adresse ne correspond à aucune attestation. Contrôlez qu’elle est complète.</p>}
        {result.state === 'error' && <p>Réessayez dans quelques instants.</p>}
        {result.state === 'revoked' && <p>Cette attestation n’est plus valable depuis le {formatDate(a.revoked_at)}.</p>}
        {a && <dl className="verify-list">
          <dt>Numéro</dt><dd>{a.certificate_number}</dd>
          <dt>Titulaire</dt><dd>{a.learner_name}</dd>
          <dt>Formation</dt><dd>{a.course_title}</dd>
          <dt>Délivrée le</dt><dd>{formatDate(a.issued_at)}</dd>
          <dt>Délivrée par</dt><dd>{a.issuer_name}</dd>
        </dl>}
      </>}
    </section>
  </main>
}
