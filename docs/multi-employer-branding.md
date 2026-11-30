# Architecture multi-employeurs et marque blanche

## Décision produit

La LMS IFAP devient une plateforme mutualisée multi-organisations. Chaque employeur dispose d'un espace identifié par une URL dédiée et d'une identité visuelle propre. L'IFAP conserve l'administration centrale et le contrôle du provisionnement des espaces.

Convention d'URL retenue :
- `/espace/ifap`
- `/espace/province-sud`
- `/espace/collectivite-demo` (collectivité de démonstration déjà présente dans la base)

Le préfixe `/espace/` évite les collisions avec les routes applicatives existantes (`/login`, `/courses`, `/learner`, `/catalog`, etc.).

## Principes d'architecture

- Conserver `organizations` et `organization_members` comme socle métier existant.
- Ne pas créer un second modèle d'organisation.
- Séparer le routage d'un espace de son identité visuelle.
- Le slug sert à résoudre l'espace et à afficher son identité ; il ne constitue jamais une autorisation.
- Les données restent cloisonnées par les politiques RLS existantes et les vérifications de rôle.
- L'IFAP provisionne les espaces et choisit leurs slugs.
- Un administrateur d'employeur modifie uniquement l'identité visuelle de sa propre organisation.

## Modèle de données

### `organization_sites`

Table de routage et d'activation :
- `organization_id` : clé primaire et FK vers `organizations.id`.
- `slug` : identifiant URL unique, minuscule, alphanumérique et tirets.
- `is_active` : autorise ou non l'accès public à l'espace.
- dates de création et de modification.

La lecture publique est limitée aux espaces actifs. Seuls les administrateurs de plateforme peuvent créer ou modifier le slug et l'activation.

### `organization_branding`

Table des éléments visuels :
- `organization_id` : clé primaire et FK.
- `display_name`, `welcome_text`.
- `logo_path`, `background_path`.
- `primary_color`, `secondary_color`.
- dates de création et de modification.

Les médias sont référencés par un chemin relatif au format `<organization_id>/<filename>`. Les chemins ne sont pas des URL libres.

### Supabase Storage

Bucket `organization-branding` :
- public pour la lecture des logos et fonds affichés avant connexion ;
- écriture, remplacement et suppression réservés aux administrateurs de la plateforme et aux administrateurs de l'organisation propriétaire ;
- types autorisés : PNG, JPEG et WebP ;
- taille maximale : 3 Mo par fichier.

Les fichiers ne doivent contenir que des éléments graphiques publics. Aucun document personnel ou pédagogique ne doit être stocké dans ce bucket.

## Résolution des espaces et navigation

Le middleware Next.js devra :
1. reconnaître le préfixe `/espace/:slug` ;
2. résoudre le slug via `organization_sites` et vérifier que l'espace est actif ;
3. transmettre le contexte d'organisation à l'application ;
4. réécrire la requête vers la route interne existante sans perdre l'URL publique ;
5. conserver le préfixe dans les liens, redirections de connexion/déconnexion, liens de catalogue et parcours.

Le contexte d'organisation est transmis par un en-tête interne défini par le middleware. Le layout serveur le lit avec `headers()` et le transmet au `TenantProvider` ; `TenantLink` utilise ce contexte explicite plutôt que `usePathname`, afin d'éviter les incohérences d'hydratation liées aux rewrites. Cet en-tête ne doit jamais être accepté depuis le navigateur comme preuve d'autorisation. Toute opération métier reste vérifiée par Supabase Auth et RLS.

Les pages internes existantes sont réutilisées : connexion, tableau de bord, catalogue, formations, espace agent, sessions, évaluations et attestations. Les liens internes seront centralisés via un helper de génération d'URL tenant-aware.

Les routes publiques transversales (ex. vérification d'attestation) doivent être explicitement classées : globale ou rattachée à l'espace émetteur. Ne pas les réécrire aveuglément.

## Personnalisation complète

L'identité visuelle doit être appliquée à :
- page de connexion ;
- en-tête et navigation ;
- tableau de bord employeur ;
- catalogue et cartes de formation ;
- espace agent et parcours ;
- pages de détail, évaluations et attestations à l'écran.

Les documents PDF et attestations pourront utiliser le logo et le nom de l'organisation émettrice lorsqu'ils sont générés pour cet employeur. Le branding ne doit pas remplacer les informations officielles de l'émetteur.

Les couleurs sont exposées sous forme de variables CSS (par exemple `--tenant-primary` et `--tenant-secondary`). Des couleurs de secours et des contrastes lisibles sont conservés.

## Administration

Dans l'administration centrale IFAP :
- provisionnement atomique d'un employeur (organisation, slug et branding initial) via la fonction `provision_organization`, réservée au rôle `platform_admin` ;
- désignation du premier administrateur employeur par invitation email via l'Edge Function `invite-initial-org-admin` ; la fonction vérifie le rôle plateforme, invite les nouveaux comptes via Auth Admin API ou rattache un compte existant, puis attribue le rôle `org_admin` via une fonction SQL atomique réservée à `service_role` ;
- un espace déjà administré ou inactif ne peut pas recevoir un second « premier administrateur » ;
- liste des employeurs et activation/suspension de leur espace depuis `/espace/ifap/admin/organizations`.
- création et activation d'un espace ;
- attribution ou modification du slug ;
- rattachement à une organisation existante ;
- aperçu de l'espace.

Dans l'administration de l'employeur :
- dépôt du logo et de l'image de fond ;
- choix des deux couleurs ;
- nom affiché et texte d'accueil ;
- prévisualisation avant publication.

Un administrateur d'employeur ne peut pas modifier le slug, l'organisation rattachée, l'activation ni les données d'un autre employeur.

## Lots de réalisation

1. Fondations SQL et règles Storage.
2. Résolution du slug et contexte tenant dans le middleware.
3. Préfixage des liens et redirections sans casser les routes existantes.
4. Interface d'administration et prévisualisation du branding.
5. Application du thème à toutes les pages et documents.
6. Tests de cloisonnement, tests d'accès public et déploiement progressif.

## État au 30 novembre 2026

- Audit initial du dépôt et de la base Supabase effectué.
- Deux organisations existantes détectées : IFAP et une collectivité de démonstration.
- Migration additive créée sur la branche `feat/multi-employer-branding` : `20261130180000_multi_employer_branding.sql`.
- Tables, politiques RLS, bucket Storage, amorçage des deux organisations existantes et script de retour arrière préparés.
- Résolution des URL `/espace/:slug` ajoutée au middleware, avec en-têtes internes reconstruits et réécriture vers les routes applicatives existantes.
- Rafraîchissement de session Supabase avant la résolution du tenant ; les cookies rafraîchis sont propagés au rewrite.
- Contrôle d'appartenance à l'organisation dès l'entrée dans un espace pour les utilisateurs connectés ; l'administrateur de plateforme conserve l'accès transversal.
- Les redirections tenant-aware refusent désormais de basculer vers le slug d'un autre employeur.
- Helper de navigation tenant-aware, `TenantProvider` et composant `TenantLink` ajoutés ; le slug transmis par le middleware est injecté dans le layout serveur et les liens internes conservent le préfixe sans dépendre de `usePathname`.
- Page de connexion et Shell commencent à utiliser l'identité visuelle de l'organisation.
- Page d'administration `Paramètres > Identité visuelle` créée avec dépôt par glisser-déposer, couleurs, texte d'accueil et aperçu.
- Administration centrale `/admin/organizations` ajoutée : liste des employeurs, création atomique d'un espace (organisation + slug + branding initial), activation et suspension.
- Fonction SQL `provision_organization` en `SECURITY INVOKER`, limitée à `platform_admin` et soumise aux politiques RLS existantes ; tests de refus pour un administrateur d'organisation et de création complète.
- Tests SQL de la migration, de l'isolation Storage, de la désignation atomique du premier administrateur et tests unitaires du helper d'URL ajoutés.
- Migration `20261130210000_initial_employer_admin.sql` ajoutée : marqueur d'affectation initiale, RPC atomique réservé à `service_role` et droits explicites pour l'Edge Function.
- Edge Function `invite-initial-org-admin` ajoutée : vérification du JWT et du rôle plateforme, invitation d'un nouveau compte ou rattachement d'un compte existant, renvoi de confirmation si le compte existant n'est pas confirmé.
- Interface centrale enrichie : désignation du premier administrateur depuis la fiche de l'employeur, état « à désigner / désigné » et retour des erreurs d'invitation.
- Tests du helper d'URL : 3 tests / 7 assertions réussis sous Node.js 22.
- Suite PostgreSQL 17 réussie : migrations, tests RLS/Storage, provisionnement, désignation atomique, refus d'une seconde désignation et privilèges du rôle technique.
- Vérification TypeScript/Deno de l'Edge Function réussie.
- Installation des dépendances et build Next.js réussis dans GitHub Actions (pnpm) sur le commit `ae1dea75336e368ccb33155973707070335c50b4`.
- Tests d'intégration réels de l'email non encore réalisés : la fonction Edge n'est pas déployée et dépend de `LMS_PUBLIC_URL`, des URL de redirection Auth et du SMTP.
- Les migrations ne sont pas appliquées au projet Supabase de production ; aucun déploiement Cloudflare n'a été effectué.

## Vérifications obligatoires avant mise en production

- Un slug inconnu ou désactivé ne donne pas accès à un espace.
- Un utilisateur de l'organisation A ne peut pas lire ou modifier les paramètres de B.
- Un administrateur d'organisation ne peut pas modifier le slug ni activer/désactiver un espace.
- Un visiteur non connecté peut charger uniquement les métadonnées visuelles publiées.
- Les uploads ne sont possibles que dans le dossier UUID de l'organisation autorisée.
- Les liens et redirections restent dans le bon espace.
- Les routes SCORM, API, webhooks et vérification publique ne sont pas altérées par les réécritures.
- Les contrastes des couleurs restent accessibles.


### Invitation du premier administrateur

La fonction Edge `invite-initial-org-admin` doit être déployée sur le projet Supabase après revue :
```bash
supabase functions deploy invite-initial-org-admin
supabase secrets set LMS_PUBLIC_URL=https://<domaine-public-lms>
```
Elle utilise les variables gérées par Supabase : `SUPABASE_URL`, une clé publishable/anon (`SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY` ou `SUPABASE_PUBLISHABLE_KEYS`) et une clé secrète/service role (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY` ou `SUPABASE_SECRET_KEYS`). La clé élevée n'est jamais exposée au navigateur. La clé service role reste uniquement dans l'environnement serveur Edge Function ; elle n'est jamais envoyée au navigateur ni stockée dans le dépôt.

L'URL de redirection `/espace/<slug>/auth/callback` doit être autorisée dans les URL de redirection Supabase Auth. Les emails d'invitation dépendent de la configuration SMTP et du modèle d'email Auth du projet.

La migration `20261130210000_initial_employer_admin.sql` ajoute le marqueur de première attribution et la fonction SQL `assign_initial_organization_admin`. Cette fonction est `SECURITY INVOKER`, refuse tout appel autre que `service_role`, et attribue le rôle et le marqueur dans une même transaction.

## Gestion des membres par employeur

La migration `20261130220000_manage_organization_members.sql` ajoute un statut `organization_members.is_active` indépendant du compte Auth global.

### Rôles
- `platform_admin` : administration transversale de la plateforme, attribuable uniquement par un autre administrateur de plateforme.
- `org_admin` : gestion des membres de son propre employeur.
- `trainer` : accès aux fonctions de formation autorisées par les politiques RLS.
- `learner` : accès à l'espace apprenant ; une fiche apprenant rattachée est nécessaire.

### Invitations et rattachement
Les Edge Functions `manage-organization-member` et `list-organization-members` vérifient le JWT, l'appartenance active et le rôle de l'appelant. La première utilise Auth Admin pour inviter/rattacher ; la seconde retourne les membres autorisés avec email Auth et, le cas échéant, nom de la fiche apprenant :
- nouveau compte : invitation par email ;
- compte existant : rattachement à l'employeur sans modifier ses identifiants ;
- rôle apprenant : création ou rattachement d'une fiche apprenant dans l'organisation ;
- aucune clé `service_role` n'est exposée au navigateur.

Variables attendues côté fonction : mêmes clés Supabase que les autres fonctions d'administration et `LMS_PUBLIC_URL`. Le callback d'invitation conserve le préfixe `/espace/:slug`.

### Suspension et protection
La suspension est locale à l'employeur : elle ne supprime pas le compte Auth et ne modifie pas les affiliations dans les autres organisations. Les fonctions RLS `is_org_member` et `is_platform_admin` ignorent les affiliations inactives. L'espace apprenant et l'accès aux formations de la période courante tiennent également compte de cette suspension ; les périodes closes restent consultables.

Un déclencheur transactionnel empêche de suspendre, rétrograder ou supprimer le dernier administrateur actif d'un employeur ou le dernier administrateur de plateforme. Les RPC `set_organization_member_role` et `set_organization_member_active` contrôlent le périmètre avant toute modification.

### Interface
- Route : `/espace/:slug/admin/members`.
- Un `org_admin` ne voit que les membres de son employeur.
- Un `platform_admin` peut choisir l'organisation et dispose d'une vue transversale.
- Les rôles et le statut sont modifiables depuis la liste.
- La page `Apprenants` conserve la gestion des fiches apprenants ; la fonction d'invitation crée ou rattache la fiche lorsqu'un utilisateur est invité avec le rôle apprenant.

### Tests
La suite `supabase/tests/branding.sql` couvre les rôles, les frontières d'organisation, la suspension/réactivation et la protection du dernier administrateur. Elle est exécutée dans le workflow GitHub Actions PostgreSQL 17. La vérification Deno couvre les trois Edge Functions d'administration.

### Limites avant production
La migration n'est pas appliquée en production et la fonction Edge n'est pas déployée. Avant toute mise en service : vérifier la configuration SMTP, `LMS_PUBLIC_URL`, les URL de redirection Supabase Auth et le parcours réel d'invitation. Ne pas exposer les clés secrètes au client.
