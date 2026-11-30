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
