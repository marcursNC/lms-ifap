# Architecture V5

## Source de vérité
Le LMS porte l’état métier : organisations, formations, déploiements, inscriptions, sessions, progression, évaluations et attestations.

## n8n
n8n orchestre les intégrations (Ammon, Microsoft 365, SharePoint, Teams). Le LMS publie des événements via `event_outbox`; n8n consomme les événements et reste idempotent.

## Événements
`learner.created`, `enrollment.created`, `course.completed`, `evaluation.passed`, `session.completed`, `certificate.issued`.

## Sécurité
Les webhooks utilisent une signature HMAC. En production, ajouter rotation des secrets, anti-rejeu, journalisation et contrôle strict des permissions.

## Virtual classroom tracking

The LMS exposes `POST /api/webhooks/virtual-classroom` for provider-neutral attendance events. Requests must carry an HMAC-SHA256 signature in `x-lms-signature`. The route is idempotent using the provider/external event ID, stores the raw event for auditability, matches participants to active learners by email or external reference, and updates attendance join/leave timestamps and duration.

Microsoft Teams can be connected through Microsoft Graph subscriptions or an intermediary such as n8n. The LMS remains the source of truth for enrollment, attendance and completion; Teams/Zoom/Webex only provide meeting events.


## Portails employeurs et marque blanche

La plateforme conserve un modèle métier unique (`organizations`, `organization_members`, `learners`, `agents`) et expose un portail par employeur via `/espace/<slug>`.

- `organization_sites` est la source de vérité pour le routage et l'activation du portail.
- `organization_branding` contient le nom affiché, le message d'accueil, le logo, l'image de fond et les couleurs.
- `organizations.slug` est synchronisé avec le slug du portail pour rester compatible avec l'inscription autonome.
- Le middleware résout le slug, rafraîchit la session Supabase, injecte le contexte tenant et réécrit vers les routes applicatives existantes.
- Le slug et les en-têtes tenant ne sont jamais une preuve d'autorisation : chaque accès métier reste soumis à Supabase Auth et RLS.
- Les pages de connexion, d'inscription, de callback et d'attente restent accessibles avant rattachement ; les pages métier exigent une appartenance active.
- Les liens internes préservent le préfixe tenant avec `TenantLink` et le helper `tenantPath`.

### Comptes et affiliations

Le compte Auth et l'identité `agents` sont conservés dans le temps. Une affiliation apprenant active est limitée à un employeur à la fois. La clôture d'une période retire le rôle apprenant de l'ancien employeur sans supprimer l'historique. Une nouvelle affiliation réutilise le même `agent_id`.

Les invitations utilisent trois Edge Functions côté serveur. Elles vérifient le JWT et les appartenances actives ; la clé service-role n'est jamais exposée au navigateur. La suspension est locale à l'employeur et ne désactive pas le compte Auth global.

### Mutations de l'espace

Les changements de slug ou d'activation passent par la RPC `update_organization_site`, réservée à un administrateur plateforme actif. Les navigateurs ne mettent pas directement à jour `organization_sites`. La synchronisation du slug avec `organizations.slug` est transactionnelle.

### État de validation

La branche d'intégration `integration/multi-employer-platform` rassemble les PR #2 et #4. Au 1er décembre 2026, les tests SQL PostgreSQL 17, les contrôles Deno et les builds Next.js / Cloudflare sont verts. La PR #5 reste en brouillon. Aucun déploiement ni changement de schéma en production n'a été effectué ; la recette email réelle attend la préproduction et la configuration SMTP/Auth.
