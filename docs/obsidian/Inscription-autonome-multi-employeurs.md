---
title: Inscription autonome multi-employeurs
aliases:
  - Auto-inscription LMS IFAP
tags:
  - LMS-IFAP
  - architecture
  - authentification
  - multi-employeurs
status: en-revue
---

# Inscription autonome multi-employeurs

## Décision

Deux entrées, un seul parcours :
- LMS IFAP générale : l'agent choisit son employeur.
- Portail employeur : l'employeur est présélectionné par le slug de l'URL.

La première implémentation utilise les routes :
- `/register`
- `/employeur/[slug]/inscription`

Le routage sur un domaine ou sous-domaine personnalisé (par exemple un domaine propre à chaque collectivité) reste une étape distincte. Le slug est la clé technique prévue pour établir cette correspondance.

## Parcours de l'agent

1. Création du compte avec e-mail et mot de passe.
2. Confirmation de l'adresse e-mail par Supabase Auth.
3. Création d'une demande de rattachement.
4. Validation par un administrateur employeur (mode par défaut).
5. Création de la fiche agent, liaison à l'identité `agents` et attribution du rôle `learner`.
6. Accès à `/learner`.

Aucun rôle d'administration ne peut être attribué par ce parcours.

## Modèle de données préparé

- `organizations.slug`
- `organizations.registration_enabled`
- `organizations.registration_requires_approval`
- `organization_registration_requests`
- Vue `registration_organizations`, limitée aux champs publics nécessaires au formulaire.

Les demandes ne sont pas modifiables directement par le navigateur. Les fonctions SQL `submit_organization_registration` et `review_organization_registration` encadrent les opérations. Le déclencheur existant de `learners` conserve la cohérence entre la fiche, l'agent et le compte.

## Activation des employeurs

L'inscription autonome est désactivée par défaut pour toutes les organisations existantes et nouvelles. Il faut activer explicitement chaque employeur après validation de son mode d'inscription. L'écran `/registration-settings` permet aux administrateurs autorisés d'ouvrir ou fermer l'inscription et de choisir la validation obligatoire ou l'approbation automatique. La RPC `update_organization_registration_settings` vérifie les droits côté base.

## Sécurité

- Confirmation e-mail obligatoire avant demande.
- Une seule affiliation ouverte par compte.
- Les demandes sont cloisonnées par employeur.
- Seuls `org_admin` et `platform_admin` peuvent approuver ou refuser.
- Le formateur ne peut pas approuver.
- L'approbation automatique est désactivée par défaut et doit être activée explicitement par l'employeur.

## État du développement

- [x] Architecture documentée
- [x] Formulaire général
- [x] Formulaire portail employeur par slug
- [x] Callback de confirmation et création de demande
- [x] Page d'attente
- [x] File de validation des demandes
- [x] Écran de paramétrage des inscriptions par employeur
- [x] Migration SQL préparée
- [x] Tests SQL préparés
- [x] Exécution de la suite SQL sur PostgreSQL 16 jetable (GitHub Actions)
- [ ] Revue des Security Advisors Supabase après migration
- [ ] Configuration des URL de redirection Supabase Auth
- [x] Build Next.js vérifié par GitHub Actions
- [ ] Déploiement de préproduction et tests avec comptes réels
- [ ] Déploiement production
- [ ] Routage des domaines personnalisés et charte graphique par employeur

**Branche de travail :** `feat/auto-inscription-multi-employeurs-clean`

**Documentation technique :** [[../inscription-autonome-multi-employeurs]]

**Règle :** ne pas appliquer la migration en production avant validation des tests et de la configuration Auth.


## Validation technique complémentaire

- Le déclencheur `organizations_assign_slug` attribue un slug aux nouveaux employeurs ; les paramètres d'inscription restent fermés par défaut.
- Une demande déjà en attente pour un employeur ne peut pas être confondue avec une demande auprès d'un autre employeur.
- Les tests couvrent aussi la visibilité de la vue publique et l'interdiction d'appeler la RPC en anonyme.
- Workflows GitHub Actions : `.github/workflows/supabase-sql-tests.yml` et `.github/workflows/app-build.yml`.
- La revue des Security Advisors faite sur la production est un état de référence pré-migration : elle remonte des avertissements sur des fonctions SECURITY DEFINER déjà présentes et sur la protection contre les mots de passe compromis. Elle ne valide pas les nouvelles fonctions, qui ne sont pas appliquées en production.


**Dernière validation automatisée :** tests SQL réussis sur le commit `aed890a` ; build Next.js réussi sur le même état applicatif. La base de production n'a pas reçu la migration.

## Plan de recette préproduction

À réaliser uniquement sur un environnement de test isolé, après déploiement de la migration sur cet environnement.

1. Ajouter l'URL de callback exacte de l'environnement dans Supabase Auth > URL Configuration : `https://<domaine-de-test>/auth/callback`. Ajouter l'URL locale uniquement si nécessaire au développement.
2. Créer ou identifier un employeur de test. Vérifier qu'il a un slug et que `registration_enabled` est désactivé par défaut.
3. Activer explicitement l'inscription pour ce seul employeur de test, en conservant `registration_requires_approval = true`.
4. Ouvrir `/register`, choisir l'employeur, créer un compte avec une adresse de test et confirmer l'e-mail.
5. Vérifier la redirection vers `/inscription-en-attente`, puis la présence d'une demande en attente.
6. Se connecter comme administrateur de cet employeur, ouvrir `/inscriptions`, valider la demande.
7. Se reconnecter avec le compte agent et vérifier l'accès à `/learner`, la fiche `learners`, le lien `agents` et le rôle `learner`.
8. Vérifier qu'un formateur et un administrateur d'un autre employeur ne peuvent ni consulter ni traiter la demande.
9. Vérifier qu'un employeur fermé n'est pas proposé et que son URL d'inscription affiche un message explicite.
10. Tester l'approbation automatique uniquement sur un second employeur de test, après activation volontaire de `registration_requires_approval = false`.

Ne pas activer l'inscription sur une organisation réelle pour cette recette. Ne pas utiliser de données personnelles réelles. La recette de production nécessitera une décision distincte et une validation de la configuration SMTP/Auth.


La page `/registration-settings` n'affiche que les organisations que l'utilisateur peut administrer via RLS. Les modifications passent par la RPC contrôlée ; un formateur, un administrateur d'un autre employeur ou un utilisateur anonyme ne peut pas modifier les paramètres.


**Validation finale du lot :** tests SQL réussis sur PostgreSQL 16 jetable (run GitHub Actions `46520728835`), build Next.js et bundle OpenNext/Cloudflare Workers réussis (run `46520728837`). Le code applicatif et la migration restent dans la PR #4 en brouillon ; aucune modification de la base de production.


## Gestion des agents — lot complémentaire

- `/learners` : annuaire avec filtre employeur, recherche et filtre actif/inactif.
- Création et modification des fiches agents.
- Désactivation/réactivation de la fiche d'affiliation, sans suppression de l'historique.
- Import CSV RH (modèle téléchargeable, séparateur `;` ou `,`, jusqu'à 1 000 lignes et 2 Mo).
- L'import ne crée pas de compte Auth et n'envoie aucun mot de passe.
- Lors de l'inscription autonome, une adresse e-mail confirmée permet de retrouver et lier la fiche RH préimportée plutôt que de créer un doublon.
- Les fiches en double ou une adresse déjà liée à un autre compte déclenchent un refus explicite.

**Point de recette :** importer une fiche RH avec un e-mail, créer le compte agent avec cette adresse, confirmer l'e-mail, puis vérifier que l'approbation lie le compte à la fiche existante et ne crée pas une deuxième fiche.


### Cycle de vie de l'affiliation

L'annuaire distingue désormais :
- **Désactiver / réactiver** : suspension temporaire de l'accès aux formations de cette fiche.
- **Terminer l'affiliation** : clôture de la période d'emploi via la RPC `end_organization_affiliation`, visible pour les administrateurs de l'employeur et les administrateurs IFAP. L'historique reste conservé.
- **Nouvelle affiliation** : après clôture, le même compte peut rejoindre un nouvel employeur. Le même `agent_id` est conservé entre les périodes. Le rôle `learner` est retiré de l'ancien employeur et créé pour le nouvel employeur ; les données pédagogiques personnelles restent accessibles.

La recette SQL vérifie qu'un formateur ne peut pas clôturer une affiliation, qu'un administrateur autorisé le peut, puis que le compte peut être rattaché à un nouvel employeur sans créer de deuxième identité agent.


**Validation après ajout de la clôture d'affiliation et du transfert de droits :** tests SQL verts sur le dernier commit `2ce7ac2` ; build Next.js et bundle Cloudflare Workers verts sur le même commit. La PR #4 est toujours en brouillon et aucune migration n'a été appliquée à Supabase production.


## Chantier suivant — invitations et gestion des comptes

### État constaté au 1er décembre 2026

La gestion des invitations n'est pas à reconstruire : une première implémentation existe dans la PR #2, branche `feat/multi-employer-branding`.

Éléments déjà présents dans cette branche :
- `supabase/functions/invite-initial-org-admin/index.ts` : invitation du premier administrateur d'un employeur par l'API Auth Admin.
- `supabase/functions/manage-organization-member/index.ts` : invitation d'un nouveau compte ou rattachement d'un compte existant, attribution du rôle et préparation de la fiche apprenant.
- `supabase/functions/list-organization-members/index.ts` : lecture des membres et récupération sécurisée de leurs adresses e-mail.
- `app/admin/members/page.jsx` : interface d'invitation, de rattachement, de changement de rôle et de suspension.
- Migrations associées : `20261130180000_multi_employer_branding.sql`, `20261130203000_provision_organizations.sql`, `20261130210000_initial_employer_admin.sql`, `20261130220000_manage_organization_members.sql`.

### Dépendances et incompatibilités à traiter

Les PR #2 et #4 sont toutes deux ouvertes en brouillon et partent de `main`. Elles modifient en commun plusieurs fichiers d'authentification et d'interface, notamment :
- `app/auth/callback/route.js`
- `app/login/page.jsx`
- `app/page.jsx`
- `app/globals.css`
- `components/Shell.jsx`
- `components/Icon.jsx`
- `supabase/README.md`

Les deux modèles d'espace employeur ne sont pas encore unifiés :
- PR #2 : espace résolu via `organization_sites.slug`, avec branding et état d'activation.
- PR #4 : `organizations.slug`, `registration_enabled` et `registration_requires_approval`.

La gestion des membres de la PR #2 dépend également de `organization_members.is_active`, des RPC de gestion des rôles et de suspension, et de la protection du dernier administrateur actif. Ces objets ne sont pas apportés par la migration de la PR #4.

Le projet Supabase de production ne déclare actuellement aucune Edge Function déployée. Les fonctions de la PR #2 sont donc du code préparé, pas un service opérationnel en production.

### Décision d'intégration

Ne pas recopier isolément les trois Edge Functions dans la PR #4. Leur modèle de données et leurs redirections de callback doivent d'abord être alignés sur l'architecture multi-employeurs retenue.

Ordre recommandé :
1. Stabiliser et intégrer l'architecture des espaces employeurs et de leur identité visuelle.
2. Unifier la résolution du slug et le callback d'authentification avec le parcours d'inscription autonome de la PR #4.
3. Porter les migrations de gestion des membres (`is_active`, RPC de rôles/suspension, protection du dernier administrateur) dans une migration cohérente, sans rejouer ni écraser les migrations déjà présentes.
4. Adapter et tester les Edge Functions d'invitation et de liste des membres sur ce schéma unifié.
5. Ajouter une recette complète : nouvel agent invité, compte existant rattaché, fiche RH préimportée, rôles, suspension locale, dernier administrateur protégé, redirections email.
6. Déployer les fonctions et migrations uniquement après validation explicite de la préproduction.

### Garde-fous de sécurité

- La clé `service_role` / secret Supabase reste exclusivement côté serveur dans les Edge Functions.
- Chaque fonction vérifie le JWT réel avec `auth.getUser(token)`, puis vérifie les droits dans `organization_members` côté serveur.
- Un administrateur employeur ne peut jamais attribuer le rôle `platform_admin`.
- Une suspension est locale à l'employeur ; elle ne désactive pas le compte Auth global.
- Les opérations de provisionnement doivent gérer les échecs partiels et les invitations concurrentes sans laisser de compte ou d'affiliation orphelins.
- Les redirections d'invitation doivent respecter le portail employeur et une liste d'URL autorisées dans Supabase Auth.

### État des branches au constat

- PR #2 — `feat/multi-employer-branding` : brouillon ouvert, 47 fichiers modifiés ; branche divergée de `main` (166 commits en avance, 4 en retard au contrôle du 1er décembre 2026).
- PR #4 — `feat/auto-inscription-multi-employeurs-clean` : brouillon ouvert, 23 fichiers modifiés ; branche alignée sur `main` puis en avance de 99 commits après la mise à jour documentaire du 1er décembre 2026.
- Aucune migration de la PR #4 appliquée en production.
- Aucune Edge Function déployée en production.
- Aucun déploiement ni changement de configuration Auth effectué pendant cette étape.


## Audit d'intégration — 1er décembre 2026

### État vérifié en direct

- Projet Supabase LMS-IFAP : actif, PostgreSQL 17.6.1, région ap-southeast-2.
- Dernière migration réellement appliquée en production : 20261129185211_lot2_espace_agent.
- Les migrations de marque blanche et de gestion des membres de la PR #2 ne sont pas présentes dans l'historique de production.
- La migration d'inscription autonome de la PR #4 n'est pas présente en production.
- Supabase ne déclare actuellement aucune Edge Function déployée (list_edge_functions retourne une liste vide).
- PR #2 : branche feat/multi-employer-branding, 166 commits en avance et 4 en retard sur main au moment du contrôle ; le diff comporte 47 fichiers.
- PR #4 : branche feat/auto-inscription-multi-employeurs-clean, 98 commits en avance sur main, sans retard ; le diff comporte 23 fichiers.

### Conséquence

La PR #2 n'est pas une simple réserve de trois fonctions isolées : elle apporte aussi un modèle de routage et de marque blanche (organization_sites / organization_branding), un middleware tenant-aware, des migrations de provisionnement et de gestion des membres, et une interface d'administration.

La PR #4 s'appuie sur un autre modèle de slug (organizations.slug) et sur un callback d'inscription général. Copier directement les Edge Functions de la PR #2 dans la branche de la PR #4 serait incorrect : elles dépendent de organization_sites, des URL /espace/<slug>/auth/callback, de organization_members.is_active et des RPC introduites par les migrations de la PR #2.

### Décision technique pour la suite

Ne pas fusionner la PR #2 dans la PR #4 et ne pas déployer ses fonctions en l'état.

Le prochain lot doit être une convergence des deux branches, en commençant par une matrice de compatibilité des schémas et des routes, puis par une branche d'intégration dédiée créée à partir de la base la plus récente. Cette convergence devra retenir un seul mécanisme de slug et une seule stratégie de callback, puis intégrer les fonctions d'invitation après adaptation et tests.

Aucune modification de code applicatif, migration, configuration Auth, Edge Function ou déploiement n'a été effectué pendant cet audit. La production est restée inchangée.

## Branche d'intégration — PR #5 (1er décembre 2026)

### Réalisation en cours

- Branche dédiée créée : integration/multi-employer-platform, à partir de l'état testé de la PR #4.
- PR #5 ouverte en brouillon : https://github.com/marcursNC/lms-ifap/pull/5.
- Portage des quatre migrations du portail employeur, du provisionnement, du premier administrateur et de la gestion des membres.
- Portage des trois Edge Functions (premier administrateur, invitation/rattachement des membres, liste des membres).
- Portage des écrans administration centrale des employeurs, gestion des membres et personnalisation graphique.
- Portage du middleware /espace/:slug, du contexte tenant et des liens tenant-aware sur les principales pages métier.
- Callback d'authentification fusionné avec l'inscription autonome ; un inscrit depuis le formulaire général est redirigé vers le portail de son employeur.
- Migration additive 20261201100000_unifier_slugs_employeurs : organization_sites.slug devient la référence de routage et synchronise organizations.slug, utilisé par le formulaire d'inscription.
- Correctif middleware : les routes /login, /register, /auth/callback et /inscription-en-attente restent accessibles avant l'approbation ; les routes métier restent protégées par l'appartenance active et RLS.
- Suite SQL branding ajoutée au runner commun et stubs Supabase fusionnés avec ceux de l'inscription autonome.

### Contrôles à terminer

- Workflow PostgreSQL 17 : exécution de toutes les migrations dans l'ordre et tests de marque blanche / rôles / Storage.
- Workflow SQL inscription autonome.
- Vérification Deno des Edge Functions.
- Build Next.js et bundle Cloudflare.
- Audit des liens tenant-aware sur les pages restantes, notamment les liens générés dynamiquement et les retours d'authentification.
- Revue des fonctions SECURITY DEFINER, des politiques RLS et des échecs partiels d'invitation avant toute préproduction.

### Sécurité et environnement

- PR #5 en brouillon, non fusionnée.
- Aucune migration appliquée à Supabase production.
- Aucune Edge Function déployée.
- Aucune URL Auth ou variable secrète modifiée.
- Le test des e-mails réels nécessite une préproduction et un SMTP configuré ; il n'est pas simulé comme réussi.

### Dernier état

Le code est porté dans la branche d'intégration, mais le chantier n'est pas déclaré terminé tant que les workflows de la PR #5 n'ont pas tous abouti et que les parcours multi-employeurs n'ont pas été testés de bout en bout.

## Validation complète de la convergence — 1er décembre 2026

### Correctifs intégrés après les premiers essais

- Les agents déjà titulaires d'un compte Auth peuvent demander une nouvelle affiliation sans recréer de compte ni de mot de passe.
- Le callback vérifie que l'organisation portée par les métadonnées correspond bien au portail employeur utilisé ; les métadonnées Auth ne permettent pas de changer d'employeur en contournant le parcours.
- Les invitations apprenant vérifient qu'il n'existe pas déjà une affiliation active auprès d'un autre employeur ; les affiliations multiples ambiguës sont bloquées.
- Les fonctions d'invitation et de provisionnement exigent un administrateur plateforme actif.
- Les changements de slug et d'activation du portail passent par la RPC `update_organization_site`, réservée à un administrateur plateforme actif. L'interface centrale utilise cette RPC ; les mises à jour directes navigateur ne sont plus autorisées par RLS.
- Le test de synchronisation du slug exécute la mutation hors du helper de test transactionnel, puis vérifie séparément le slug du portail et celui de l'organisation.

### Résultats automatisés verts

- Workflow `LMS multi-employer validation` : run **46536200164** — Deno TypeScript des trois Edge Functions, helper tenant, rejeu de toutes les migrations PostgreSQL 17, tests RLS/Storage/roles et build Next.js : **succès**.
- Workflow `Supabase SQL tests` : run **46536200105** — tests d'inscription autonome, rattachement RH, clôture et réaffiliation : **succès**.
- Workflow `Next.js application build` : run **46536200185** — build Next.js et bundle OpenNext / Cloudflare Workers : **succès**.

### État de la PR d'intégration

- PR #5 : https://github.com/marcursNC/lms-ifap/pull/5
- Branche : `integration/multi-employer-platform`.
- PR laissée en brouillon ; aucune fusion effectuée.
- La documentation `supabase/README.md` et `docs/architecture.md` a été mise à jour sur la branche.

### Ce qui reste volontairement non réalisé

- Aucun SQL n'a été appliqué au projet Supabase de production.
- Aucune Edge Function n'a été déployée.
- Aucune configuration Auth, URL de redirection ou secret SMTP n'a été modifié.
- Les invitations et confirmations email réelles restent à tester en préproduction avec SMTP et URL publique configurés.
- Les tests automatisés ne remplacent pas la recette navigateur des portails (agent, administrateur employeur, IFAP) et la vérification de l'isolation visuelle et fonctionnelle.

**Conclusion :** convergence technique et validation automatisée réussies sur la branche d'intégration. Le prochain lot est la recette de préproduction, puis une décision explicite de fusion et de déploiement.
