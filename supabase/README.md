# Base de données

## `migrations/`
- 32 fichiers : export exact de `supabase_migrations.schema_migrations` (production, 27/11/2026).
- `20261125000000_rattrapage_hors_historique.sql` : objets créés directement en base, sans migration enregistrée. Reconstitué depuis la production. Comprend l'effet de `database/patches/v38_function_search_path.sql`.
- `20261126184023_deploiement_organisations.sql` : déploiement vers une organisation. Appliquée en production. Retour arrière dans `rollback/`, tests par `tests/run.sh deploiement` sur une base jetable.
- `20261126194226_achevement_attestations.sql` : achèvement des formations et attestations calculés par la base. Appliquée en production. Tests par `tests/run.sh achevement`.
- `20261126231243_editeur_contenu.sql` : droits sur les contenus, bucket privé `course-resources`, retrait sans perte de trace, ordre et publication. Appliquée en production. Tests par `tests/run.sh contenu` ; retour arrière dans `rollback/` (colonnes et bucket conservés).

## Attention avant `supabase db push`
La production ne connaît pas la version `20261125000000` et ses objets existent déjà. La déclarer appliquée au préalable, sans exécuter le SQL :

    supabase migration repair --status applied 20261125000000

## Vérification
Rejeu des 33 fichiers sur une base PostgreSQL 16 vide (après `verification/stubs_supabase.sql`), puis comparaison avec la production (PostgreSQL 17) au moyen de `verification/empreinte_schema.sql` : 629 objets sur 629 identiques (fonctions, politiques RLS, déclencheurs, colonnes, contraintes, index, vues, types, activation RLS).

Non comparés : privilèges (GRANT), contenu des tables dont les compartiments de stockage, réglages du projet Supabase.

`database/schema.sql` est l'ancien schéma initial et ne reflète plus la base.

`20261127001634_scorm_lecteur.sql` (modules SCORM) : appliquée en production le 27/11/2026. Tests : `tests/scorm.sql`. Retour arrière dans `rollback/`.

`20261129181619_lot2_fondations.sql` (lot 2, étape 1 : périodes chez un employeur) : appliquée en production le 30/11/2026. Tests : `tests/run.sh rattachements`. Retour arrière dans `rollback/`, refusé dès qu’une période est fermée.

`20261129185211_lot2_espace_agent.sql` (lot 2, étape 2 : « Mes employeurs » et évaluation rattachée à l’inscription) : appliquée en production le 30/11/2026. Tests : `tests/run.sh espace_agent`. Retour arrière dans `rollback/`, après retour à la version précédente de l’application.


## Inscription autonome multi-employeurs — en revue

- `20261201090000_inscription_autonome_multi_employeurs.sql` : slugs des organisations existantes et nouvelles, activation des inscriptions, demandes de rattachement, validation par l'administrateur employeur et mode automatique optionnel. **Préparée sur une branche, non appliquée en production.**
- Tests `tests/inscription.sql` : réussis via GitHub Actions sur PostgreSQL 16 jetable (`.github/workflows/supabase-sql-tests.yml`), incluant les valeurs par défaut, la visibilité publique, le refus des e-mails non confirmés, le cloisonnement, le rattachement à une fiche RH existante, la clôture d'une affiliation et le transfert de droits.
- Build Next.js : réussi via `.github/workflows/app-build.yml`.
- Avant merge : revue finale des privilèges/RLS, configuration de l'URL `/auth/callback` dans Supabase Auth et recette de bout en bout en préproduction.


### Gestion des agents par employeur

La page `/learners` permet la recherche, la modification, l'activation/désactivation et l'import CSV des fiches agents. L'import crée des fiches sans compte Auth ; l'inscription autonome peut ensuite rattacher le compte confirmé à la fiche RH existante. Les tests d'inscription couvrent le rattachement sans doublon. Les écritures restent soumises aux politiques RLS et aux triggers de protection des affiliations.

La RPC `end_organization_affiliation` permet à un administrateur employeur ou IFAP de terminer une période sans supprimer l'historique. Les périodes successives d'un même compte réutilisent le même `agent_id`. La clôture retire le rôle `learner` de l'ancien employeur ; les données propres de l'agent restent accessibles.


## Architecture multi-employeurs — branche d'intégration

La branche `integration/multi-employer-platform` réunit les travaux de marque blanche, de gestion des membres et d'inscription autonome.

### Migrations préparées, non appliquées en production

- `20261130180000_multi_employer_branding.sql` : tables `organization_sites` et `organization_branding`, politiques RLS et bucket public limité aux logos/fonds de portail.
- `20261130203000_provision_organizations.sql` : provisionnement atomique d'un employeur et de son espace.
- `20261130210000_initial_employer_admin.sql` : attribution atomique du premier administrateur.
- `20261130220000_manage_organization_members.sql` : statut d'appartenance, rôles contrôlés, suspension locale et protection du dernier administrateur.
- `20261201090000_inscription_autonome_multi_employeurs.sql` : demandes d'inscription, rattachement et gestion du cycle de vie agent.
- `20261201100000_unifier_slugs_employeurs.sql` : synchronisation du slug portail et du slug d'inscription.
- `20261201110000_fix_organization_sites_admin_update.sql` : mutation des espaces par RPC contrôlée `update_organization_site`, réservée à un administrateur plateforme actif.

### Source de vérité du routage

`organization_sites.slug` pilote l'URL publique `/espace/<slug>`. Le champ `organizations.slug` reste synchronisé pour alimenter le formulaire d'inscription existant. Les modifications du slug et de l'activation passent par `public.update_organization_site` ; les navigateurs n'ont pas de droit de mise à jour directe sur les espaces.

### Edge Functions à déployer après recette

- `invite-initial-org-admin`
- `manage-organization-member`
- `list-organization-members`

Ces fonctions vérifient le JWT réel et les appartenances actives côté serveur. La clé service-role reste exclusivement dans l'environnement Edge Function. Les invitations utilisent le callback tenant-aware `/espace/<slug>/auth/callback`.

#### Configuration CORS des Edge Functions

Les trois fonctions utilisent désormais le helper partagé `functions/_shared/cors.ts` :

- `LMS_PUBLIC_URL` : origine canonique de la LMS, sans chemin (par exemple `https://lms.exemple.nc`). Elle doit être définie dans l'environnement de chacune des trois fonctions.
- `LMS_ALLOWED_ORIGINS` : liste facultative d'origines supplémentaires séparées par des virgules, pour les domaines de recette ou les futurs domaines personnalisés d'employeurs.
- Les origines sont comparées exactement après normalisation ; aucune origine générique `*` n'est renvoyée.
- Les pré-vols `OPTIONS` sont traités ; les réponses portent `Vary: Origin`. Une origine non autorisée reçoit un refus HTTP 403.
- Les appels serveur-à-serveur sans en-tête `Origin` restent possibles, sans ouvrir CORS.
- Les portails actuels en `/espace/<slug>` partagent la même origine : aucun domaine distinct par employeur n'est requis.

Tests Deno du helper : `deno test supabase/functions/_shared/cors_test.ts`. Les variables d'environnement devront être configurées avant le déploiement des Edge Functions ; aucune configuration Supabase de production n'a été modifiée.

### Validation automatisée

Le workflow `.github/workflows/multi-employer-tests.yml` vérifie :
- Deno TypeScript des trois Edge Functions ;
- tests du helper d'URL tenant ;
- rejeu de toutes les migrations sur PostgreSQL 17 et tests RLS/Storage/roles ;
- build Next.js.

Le workflow `.github/workflows/app-build.yml` vérifie également le build Next.js et le bundle Cloudflare Workers.

**État au 1er décembre 2026 :** tests SQL d'inscription et tests multi-employeurs réussis sur base jetable ; vérification Deno réussie ; build Next.js et bundle Cloudflare réussis. PR #5 en brouillon. Aucune migration n'est appliquée à la production, aucune Edge Function n'est déployée et aucune configuration Auth/SMTP n'a été modifiée. La recette des emails réels reste à effectuer en préproduction.
