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


## Inscription autonome multi-employeurs — en préparation

- `20261201090000_inscription_autonome_multi_employeurs.sql` : slug de portail, activation des inscriptions, demandes de rattachement, approbation par l'administrateur employeur et mode automatique optionnel. **Préparée sur une branche, non appliquée en production.**
- Tests : `tests/inscription.sql`, à exécuter avec `tests/run.sh inscription` sur une base jetable.
- La migration ajoute une exigence de confirmation de l'adresse e-mail avant la création de la demande. Aucun droit d'administration n'est attribué.
- Ne pas fusionner ou déployer avant exécution des tests, revue des privilèges/RLS et configuration des URL de redirection Supabase Auth.


- `20261201090000_inscription_autonome_multi_employeurs.sql` : préparation de l'inscription autonome multi-employeurs. Génère les slugs des employeurs existants et futurs, ferme les inscriptions par défaut, et encadre les demandes et approbations. **Non appliquée en production.**
- Tests `tests/inscription.sql` : réussite via GitHub Actions sur PostgreSQL 16 jetable (`.github/workflows/supabase-sql-tests.yml`), incluant l'exposition publique, les valeurs par défaut et le refus d'une adresse non confirmée.
- Le build Next.js est contrôlé séparément par `.github/workflows/app-build.yml`.
