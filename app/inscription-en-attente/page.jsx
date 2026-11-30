import Link from '../../components/TenantLink'

export default function RegistrationPendingPage() {
  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand"><b>IFAP</b><span>Formation</span></div>
        <div className="login-body">
          <h1>Demande transmise</h1>
          <p>Votre compte est créé. Votre rattachement à l'employeur sera activé après validation par son administrateur.</p>
          <p className="muted small">Vous pouvez vous reconnecter à tout moment pour retrouver votre espace lorsque votre demande aura été approuvée.</p>
          <Link className="btn" href="/login">Retour à la connexion</Link>
        </div>
      </section>
    </main>
  )
}
