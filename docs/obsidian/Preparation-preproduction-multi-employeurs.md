# Mise en place de la préproduction — LMS IFAP

> Objectif : préparer une recette multi-employeurs réelle sans exposer les données ni les comptes de production. Ce document est un mode opératoire de préparation, pas une autorisation de déploiement.

## 1. Règle de séparation

La préproduction doit être indépendante de la production sur les quatre plans suivants :

- projet Supabase (Auth, base PostgreSQL, Storage et Edge Functions) ;
- variables d'environnement de l'application Next.js / Cloudflare ;
- URL publique et domaines de redirection Auth ;
- boîtes e-mail et fournisseurs SMTP.

Ne jamais réutiliser le projet Supabase de production pour cette recette, même temporairement. Ne jamais copier de données personnelles réelles. Utiliser uniquement des identités fictives et des adresses de test contrôlées.

## 2. Ressources à préparer

| Ressource | Valeur attendue | Contrôle |
|---|---|---|
| Projet Supabase | Projet distinct, région adaptée | Le Project Ref est différent de la production |
| Base PostgreSQL | Version compatible avec les tests (17) | Connexion et migrations vérifiées |
| Auth | URL de préproduction + callbacks autorisés | Confirmation et invitation redirigent vers la préproduction |
| Storage | Buckets nécessaires créés par les migrations | Aucun bucket de production partagé |
| Edge Functions | Trois fonctions multi-employeurs | Variables CORS et secrets configurés |
| Application preview | Worker/URL réservée à la recette | Variables Supabase de staging uniquement |
| E-mail | SMTP sandbox ou boîte de test | Aucun message envoyé à de vrais agents |
| Comptes | Profils IFAP, employeurs A/B et agents fictifs | Aucun compte réel réutilisé |

## 3. Configuration à prévoir

### Application Cloudflare / Next.js

Créer un jeu de variables propre à la préproduction, sans modifier les variables de production :

- `NEXT_PUBLIC_SUPABASE_URL` : URL du projet Supabase de préproduction.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` : clé publique/publishable du projet de préproduction.
- Toute autre variable serveur requise par l'application, avec une valeur de préproduction dédiée.

Vérifier dans les paramètres du Worker de preview que les variables et secrets ne pointent pas vers le projet de production. Ne pas afficher les valeurs de secrets dans les logs.

### Edge Functions Supabase

Pour chacune des trois fonctions :

- `invite-initial-org-admin`
- `manage-organization-member`
- `list-organization-members`

Configurer :

- `LMS_PUBLIC_URL` : origine exacte de l'application de préproduction, sans chemin.
- `LMS_ALLOWED_ORIGINS` : origines supplémentaires explicites si plusieurs URL de recette sont nécessaires.

Les secrets Supabase standard doivent rester dans le gestionnaire de secrets du projet de préproduction. Ne jamais les committer.

### Supabase Auth

Configurer uniquement les URL de préproduction :

- Site URL : origine de l'application de préproduction.
- Redirect URLs : callback général `/auth/callback` et callbacks tenant-aware utilisés par les liens d'invitation/confirmation.
- Vérifier que les liens reçus par e-mail restent sur le domaine de préproduction.

Les URL exactes doivent être adaptées au domaine effectivement retenu. Ne pas ajouter de joker de domaine large.

## 4. Base et migrations : séquence prudente

Le dépôt contient un historique de migrations reconstitué et des migrations déjà appliquées en production. Certaines opérations de production sont décrites dans `supabase/README.md`. La base de staging étant neuve, ne pas lancer aveuglément `supabase db push` avant d'avoir vérifié la séquence de bootstrap.

Procédure :

1. Confirmer le Project Ref du projet de staging et le comparer au Project Ref de production.
2. Lire `supabase/README.md`, `supabase/tests/run.sh` et les workflows SQL de la branche.
3. Rejouer les migrations dans l'ordre sur une base jetable PostgreSQL 17, comme le fait la CI.
4. Vérifier la cohérence du schéma, les extensions, les rôles Supabase, les buckets et les privilèges spécifiques à Supabase.
5. Déterminer la procédure de bootstrap staging et la faire relire avant toute commande distante.
6. Appliquer les migrations uniquement au projet staging, puis exécuter les tests SQL et les contrôles RLS.
7. Ne pas utiliser `migration repair` pour masquer une migration non exécutée. N'enregistrer une migration comme appliquée que si ses effets ont réellement été vérifiés.

**Point de blocage volontaire :** aucun SQL distant ni aucune migration ne doit être exécuté tant que le projet cible et la séquence de bootstrap ne sont pas confirmés.

## 5. Jeu de données fictif minimal

Créer deux employeurs distincts :

- Employeur A : slug `recette-a`, identité visuelle A.
- Employeur B : slug `recette-b`, identité visuelle B.

Créer les comptes suivants avec des adresses de test :

| Compte | Rôle | Employeur |
|---|---|---|
| admin-ifap | Administrateur plateforme | Central |
| admin-a | Administrateur employeur | A |
| admin-b | Administrateur employeur | B |
| formateur-a | Formateur | A |
| agent-a | Agent apprenant | A |
| agent-sans-employeur | Agent sans affiliation | Aucun |
| agent-existant | Compte Auth préexistant à rattacher | Aucun au départ |

Utiliser des mots de passe temporaires générés et conservés dans un gestionnaire de secrets. Ne pas les inclure dans Obsidian, les tickets ou les captures.

## 6. Secrets CI à créer uniquement lorsque le staging existe

Les noms ci-dessous sont des noms proposés pour GitHub Actions, pas des secrets déjà configurés :

- `LMS_STAGING_BASE_URL`
- `LMS_STAGING_SUPABASE_URL`
- `LMS_STAGING_SUPABASE_ANON_KEY` (ou clé publishable équivalente)
- `LMS_E2E_ADMIN_A_EMAIL` et `LMS_E2E_ADMIN_A_PASSWORD`
- `LMS_E2E_ADMIN_B_EMAIL` et `LMS_E2E_ADMIN_B_PASSWORD`
- `LMS_E2E_LEARNER_A_EMAIL` et `LMS_E2E_LEARNER_A_PASSWORD`

Les secrets doivent être créés dans l'environnement GitHub dédié à la préproduction, avec accès restreint. Ne pas les créer avant que le projet de staging soit prêt. Préférer des identifiants de test à durée de vie limitée et réinitialisables.

## 7. Recette à exécuter dans cet ordre

1. Vérifier les pages publiques et le branding A/B.
2. Tester les connexions des comptes A et B.
3. Tester les refus d'accès croisé par URL directe, route serveur, API et requête RLS.
4. Tester invitation, compte existant, inscription autonome, confirmation e-mail et approbation RH.
5. Tester suspension/réactivation et maintien des affiliations distinctes.
6. Tester création de formation, inscription, SCORM, achèvement, attestation et reporting.
7. Archiver les preuves expurgées et consigner chaque statut dans la matrice de recette.

Un test d'isolation doit prouver que le serveur et la base refusent l'accès ; le simple masquage d'un menu n'est pas une preuve.

## 8. Conditions avant toute mise en production

- Tous les scénarios critiques de la matrice de recette sont exécutés.
- Aucun défaut bloquant ou critique ouvert.
- Revue indépendante des politiques RLS, RPC, Edge Functions et callbacks.
- Sauvegarde et plan de retour arrière documentés.
- PR relue et approuvée.
- Accord explicite du responsable avant fusion et déploiement production.

## 9. État au 1er décembre 2026

- Les tests automatisés SQL, Deno, routage tenant, sécurité des redirections, Playwright public et build Cloudflare sont validés sur la branche d'intégration.
- La preview Cloudflare sert aux contrôles publics ; elle ne constitue pas à elle seule un environnement de recette authentifiée.
- À la date de cette première rédaction, le projet de staging, les boîtes e-mail de test et les comptes fictifs n'étaient pas encore disponibles ; voir les sections 10 à 12 pour l'état actualisé.
- Aucun déploiement de migration multi-employeurs, d'Edge Function, de configuration Auth/SMTP ou d'application sur la production n'est autorisé ou réalisé dans le cadre de cette préparation.
## 10. Projet Supabase de préproduction créé — 1er décembre 2026

Le projet dédié a été créé dans l'organisation habituelle `marcursNC's Org`.

| Paramètre | Valeur |
|---|---|
| Projet | `LMS-IFAP-STAGING` |
| Project Ref | `fmlhyymjkswthzokotkm` |
| Région | `ap-southeast-2` (Sydney) |
| PostgreSQL | 17.12 |
| Statut à la vérification | `ACTIVE_HEALTHY` |
| Coût de création retourné par Supabase | 0 USD/mois |

Le projet de production `LMS-IFAP` conserve le Project Ref `yzrzcidecfojywfvnvtr`. Il n'a pas été modifié.

### État initial constaté

- L'historique des migrations du staging est vide (aucune migration appliquée).
- L'historique du projet de production contient 41 migrations au moment du contrôle.
- Le staging est donc une base neuve et ne doit pas recevoir aveuglément un `supabase db push`.
- Les instructions de bootstrap doivent être établies à partir de l'ensemble des migrations du dépôt, des opérations historiques hors migration et des stubs Supabase utilisés par la CI.
- Aucune donnée, identité, pièce jointe ou donnée personnelle de production n'a été copiée.
- Aucun secret, clé API ou mot de passe n'est consigné dans ce document.

### Prochaine étape technique

1. Inventorier toutes les migrations de la branche d'intégration et leurs dépendances.
2. Reconstituer un bootstrap reproductible pour une base Supabase neuve, en tenant compte des objets historiques hors migration.
3. Rejouer ce bootstrap sur PostgreSQL jetable et vérifier schéma, extensions, privilèges, RLS et Storage.
4. Faire contrôler le plan avant toute application SQL distante sur `LMS-IFAP-STAGING`.
5. Configurer ensuite Auth, SMTP sandbox, Edge Functions et variables Cloudflare propres au staging.

**Garde-fou :** ne pas exécuter de migration sur le projet de production. Ne pas appliquer de migration distante au staging tant que le bootstrap n'a pas été validé sur une base jetable.

## 11. Bootstrap de la base de préproduction — 1er décembre 2026

Le bootstrap a été appliqué avec succès au projet `LMS-IFAP-STAGING` (`fmlhyymjkswthzokotkm`). Les 51 fichiers de migration présents sur la branche `integration/multi-employer-platform` ont été appliqués séquentiellement, dans l'ordre de leurs versions, y compris le rattrapage historique `20261125000000`.

La table `supabase_migrations.schema_migrations` a ensuite été vérifiée : 51 entrées, 51 versions alignées sur les préfixes de fichiers, aucun nom inattendu. Cela préserve la correspondance entre le dépôt et l'historique du projet pour les opérations ultérieures.

### Contrôles après application

| Contrôle | Résultat |
|---|---:|
| Migrations appliquées | 51 / 51 |
| Tables du schéma public | 31 |
| Tables publiques sans RLS | 0 |
| Politiques RLS publiques | 60 |
| Vues publiques | 5 |
| Buckets attendus présents | 5 / 5 |
| Organisations initiales | 2 |
| Contrôles Supabase security/performance/health disponibles | complets |

Les deux organisations présentes sont les enregistrements de démonstration créés par la migration initiale. Aucune donnée personnelle de production n'a été copiée.

### Alertes Supabase à traiter avant la recette fonctionnelle

Le linter Supabase signale des avertissements, sans constat critique dans le contrôle effectué :

- une fonction publique `verify_attestation(uuid)` en `SECURITY DEFINER`, prévue pour la vérification publique par jeton ; vérifier que son retour reste strictement minimal ;
- plusieurs RPC publiques en `SECURITY DEFINER` accessibles aux utilisateurs authentifiés : contrôler individuellement les vérifications d'identité, d'appartenance et de périmètre ;
- six politiques RLS qui réévaluent des fonctions Auth par ligne ; optimisation possible avec `(select auth.uid())` ;
- quatre paires d'index redondants et plusieurs politiques permissives multiples ; à examiner sans supprimer d'index ni modifier les droits à l'aveugle.

Ces avertissements sont consignés comme éléments de revue ; aucune correction opportuniste n'a été appliquée à la base de staging.

### État de la recette

- Le rejeu complet des migrations est couvert par le workflow PostgreSQL 17 de la branche ; les tests SQL multi-employeurs/branding ont été validés dans ce workflow.
- Le test d'inscription autonome dispose d'un workflow SQL dédié.
- Les tests fonctionnels authentifiés sur le vrai projet Supabase de staging restent à réaliser avec des comptes fictifs.
- Les paramètres Auth, callbacks, SMTP sandbox, Edge Functions et variables Cloudflare de staging ne sont pas encore configurés.
- Aucun déploiement, migration ou réglage de production n'a été effectué.

**Prochaine étape :** configurer le périmètre Auth/e-mail de préproduction, déployer les trois Edge Functions sur le seul projet staging avec CORS restreint, puis créer les comptes de recette et exécuter les parcours authentifiés.

## 12. Comparaison avec la production et contrôle des alertes

Comparaison effectuée par version de migration (et non par libellé, qui peut différer selon l'outil) :

- Production : 42 migrations enregistrées.
- Staging : 51 migrations enregistrées.
- Versions communes : 42 / 42 ; aucune migration de production ne manque dans le staging.
- 9 versions supplémentaires dans le staging : le rattrapage historique `20261125000000` et les 8 migrations multi-employeurs de la branche.

Le contrôle Supabase avec le seuil « critical » ne remonte aucune alerte critique. Les avertissements de sécurité et de performance listés en section 11 restent à examiner avant ouverture de la recette ; « aucune alerte critique » ne signifie pas que la revue de sécurité est terminée.

**Note de mise à jour documentaire :** la section 9 décrit l'état initial du runbook avant création du projet. Les sections 10 à 12 font foi pour l'état réel après bootstrap.

## 13. Tests fonctionnels SQL sur le vrai staging — 1er décembre 2026

Des tests complémentaires ont été exécutés directement sur `LMS-IFAP-STAGING`, dans des transactions terminées par `ROLLBACK`. Ils utilisent des identifiants et adresses fictifs temporaires.

| Scénario | Résultat observé |
|---|---|
| Isolation RLS administrateur A | 1 organisation visible, 1 membre visible, 0 membre de B visible |
| Isolation RLS administrateur B | 1 organisation visible, 1 membre visible, 0 membre de A visible |
| Inscription autonome + approbation RH | Demande approuvée, 1 fiche agent active, 1 membership apprenant, 1 agent |
| Provisionnement d'un employeur + premier administrateur | 1 espace actif, 1 branding, 1 membership org_admin, marqueur d'attribution initiale renseigné |

Contrôle après rollback : 0 organisation de test, 0 fiche agent de test et 0 compte Auth de test conservés.

Ces contrôles valident le comportement SQL/RLS du projet réel. Ils ne remplacent pas les tests HTTP des Edge Functions, les parcours navigateur authentifiés ni la vérification des e-mails.
