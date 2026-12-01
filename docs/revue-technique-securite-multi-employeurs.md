# Revue technique ciblée — invitations, callbacks et sécurité multi-employeurs

**Date :** 1er décembre 2026  
**Branche examinée :** `integration/multi-employer-platform`  
**Périmètre :** Edge Functions, callback Auth, middleware tenant, migrations et workflows CI.  
**Statut :** revue statique approfondie ; ne remplace pas une recette dynamique ni un audit de sécurité externe.

## 1. Éléments vérifiés

Les trois workflows GitHub Actions déclenchés sur le commit `0975991ac2584fea197de0035ec947184666a472` sont terminés avec succès :

| Workflow | Run | Résultat |
|---|---:|---|
| Next.js application build + bundle Cloudflare | 46557009742 | Succès |
| Supabase SQL tests — inscription | 46557009806 | Succès |
| LMS multi-employer validation | 46557009864 | Succès |

Les étapes observées comprennent le build Next.js/OpenNext, les tests SQL sur PostgreSQL jetable, la vérification Deno, les tests tenant, RLS/Storage et le build. Ces validations concernent le commit cité, pas automatiquement les commits documentaires postérieurs. Elles ne prouvent pas l'envoi réel des e-mails ni le comportement en navigateur.

## 2. Contrôles positifs observés

- Les Edge Functions valident le JWT via `auth.getUser(token)` avant les opérations privilégiées.
- La clé service-role reste côté serveur.
- Les autorisations d'administration sont vérifiées côté serveur dans `organization_members`.
- Un administrateur employeur ne peut pas attribuer le rôle `platform_admin`.
- La liste des membres est limitée au périmètre autorisé.
- Les inscriptions autonomes exigent une adresse confirmée et l'ouverture explicite des inscriptions.
- Le callback vérifie la cohérence entre portail tenant et organisation.
- Les en-têtes tenant fournis par le navigateur sont supprimés avant résolution du slug.
- Les mutations du slug et de l'activation passent par la RPC contrôlée `update_organization_site`.
- La protection du dernier administrateur actif est réalisée au niveau base.

## 3. Points à traiter avant préproduction

### SEC-01 — Course concurrente pendant une invitation

**Fichier :** `supabase/functions/manage-organization-member/index.ts`.

Le flux Auth crée ou retrouve le compte, puis appelle désormais une RPC SQL unique pour vérifier le rattachement et écrire membership + fiche apprenant. Le contrôle du doublon et les écritures sont sérialisés par verrou transactionnel sur le couple organisation/utilisateur.

**Scénario concret :**
1. La requête A crée le compte Auth et reçoit `createdByInvitation = true`.
2. La requête B, exécutée presque simultanément pour le même e-mail, retrouve ce compte existant.
3. A et B vérifient toutes deux qu'aucune membership n'existe.
4. B insère la membership et poursuit la création de la fiche apprenant.
5. A tente la même insertion ; la contrainte unique la fait échouer.
6. A exécute alors `deleteUser(invitedUser.id)`. Cette suppression peut supprimer le compte que B vient de rattacher, avec les effets de cascade associés.

Le nettoyage des chemins d'erreur peut aussi supprimer une membership par couple organisation/utilisateur sans prouver qu'elle a été créée par la requête qui la supprime. Le risque n'est donc pas théorique : l'Edge Function contient un mécanisme de compensation qui ne possède pas l'information de propriété nécessaire pour annuler sans toucher le travail concurrent.

**Correction appliquée sur la branche :**
- le compte Auth n'est plus supprimé en compensation d'une erreur métier ;
- migration `20261201120000_provision_organization_member_atomique.sql` : RPC `public.provision_organization_member(...)`, avec verrou `pg_advisory_xact_lock`, contrôle du compte Auth, détection des memberships et affiliations actives, réutilisation d'une fiche RH précréée, création/liaison de la fiche apprenant et insertion de membership dans la même transaction ; une répétition exacte après succès est acceptée sans doublon ;
- exécution de la RPC réservée à `service_role` ; `PUBLIC`, `anon` et `authenticated` sont révoqués ; `SECURITY DEFINER`, `search_path = ''`, objets qualifiés ;
- Edge Function modifiée pour remplacer les écritures réseau séparées par cet appel unique ;
- compte Auth conservé en cas d'échec, pour permettre une reprise.

**Limites restantes :** le verrou rend atomique et sérialisé le provisionnement d'un même couple organisation/compte. La suite SQL ajoutée vérifie le cas nominal, le lien `agents`/`learners`, les privilèges et la reprise idempotente sans doublon. Elle ne constitue pas un test de concurrence à deux connexions indépendantes. La RPC ne rend pas l'envoi e-mail transactionnel avec PostgreSQL.

La RPC privilégiée devra être inaccessible à `anon` et `authenticated`, avec `EXECUTE` accordé uniquement à `service_role`, un `search_path = ''` et des noms de tables qualifiés. Revoir les droits effectifs après migration avec les Security Advisors.

**Priorité : validation dynamique encore bloquante avant ouverture générale de la gestion des membres.**

### SEC-02 — Atomicité membership / fiche apprenant

**Fichier :** `supabase/functions/manage-organization-member/index.ts`.

Depuis la migration `20261201120000_provision_organization_member_atomique.sql`, la fiche apprenant et la membership sont écrites dans une seule transaction PostgreSQL appelée par `provision_organization_member`. Un arrêt avant validation de la transaction annule les deux écritures. L'appel Auth / invitation et l'envoi du mail restent hors de cette transaction.

**Correction appliquée :**
- membership + fiche apprenant sont écrites dans la même transaction PostgreSQL ;
- l'Edge Function conserve l'authentification, le contrôle du rôle de l'appelant et la création/récupération Auth ;
- la RPC réutilise les déclencheurs existants de liaison `agents` / `learners` ;
- un test SQL vérifie la cohérence de cette liaison.

**Limite :** la création Auth et l'envoi du courriel restent des opérations externes à la transaction. Un compte Auth peut donc exister sans membership si la RPC échoue ; il est conservé pour reprise.

**Priorité : élevée, liée à SEC-01.**

### SEC-03 — Origine CORS

**Fichiers :** Edge Functions de gestion des membres, liste et invitation initiale.

Les réponses utilisent `Access-Control-Allow-Origin: *`. Les endpoints exigent un bearer token et contrôlent les droits côté serveur : ce réglage n'est pas à lui seul une preuve de contournement. Il reste préférable de limiter les origines aux domaines LMS de production et de recette, y compris les portails employeurs, avec `Vary: Origin`.

**Priorité : moyenne, avant exposition publique.**

### SEC-04 — Invitations réelles et redirections Auth

Tester avec SMTP de recette : nouvel utilisateur, compte existant, compte non confirmé, lien expiré, renvoi, callback vers le bon portail et refus d'un lien utilisé sur le mauvais portail. N'utiliser aucune adresse réelle d'agent.

**Priorité : bloquante pour l'acceptation fonctionnelle.**

### SEC-05 — Isolation navigateur

Tester avec Playwright : navigation A vers B, session déjà ouverte sur A puis accès à B, routes d'authentification, retours après confirmation e-mail, liens profonds, rafraîchissement et navigation mobile.

**Priorité : bloquante pour la recette.**

## 4. Couverture de tests à compléter

Le script `supabase/tests/run.sh` sait rejouer les migrations et lancer les suites SQL, mais la branche ne dispose pas encore d'une suite dédiée couvrant les Edge Functions de gestion des membres et le scénario de concurrence décrit en SEC-01.

Tests à ajouter :
- deux invitations simultanées du même e-mail dans le même employeur ;
- deux invitations simultanées du même e-mail dans deux employeurs différents ;
- nouvelle tentative après succès partiel Auth mais échec de la RPC ;
- membre déjà présent actif ou suspendu ;
- fiche apprenant précréée non reliée, déjà reliée au même compte ou reliée à un autre compte ;
- absence de suppression d'un compte Auth ou d'une membership appartenant à une autre requête ;
- contrôle des privilèges SQL : RPC inaccessible à `anon` et `authenticated`, accessible au seul `service_role`.

La concurrence doit être testée avec deux connexions PostgreSQL indépendantes ou deux appels Edge Function simultanés ; une suite SQL séquentielle seule ne suffit pas.

## 5. Limites et environnement

- Aucun environnement Supabase de préproduction n'a été créé : le branching est indisponible sur le niveau de forfait actuel.
- Aucune Edge Function du lot n'est déployée sur la production.
- Aucune migration du lot multi-employeurs n'a été appliquée à la production.
- Aucun SMTP réel ni parcours navigateur Playwright n'a été exécuté dans cette revue.
- Les avertissements Security Advisors préexistants doivent être distingués des objets du nouveau lot sur un environnement isolé.

## 6. Plan d'action priorisé

1. [ ] Ajouter une RPC privée/privilégiée et transactionnelle pour rattacher membership + fiche apprenant.
2. [ ] Rendre le flux d'invitation idempotent et supprimer les suppressions Auth/membership non sûres.
3. [ ] Ajouter les tests de concurrence avec deux connexions indépendantes.
4. [ ] Ajouter les tests Deno des Edge Functions (JWT absent/invalide, rôle interdit, mauvais employeur, doublon, reprise).
5. [ ] Restreindre CORS aux origines autorisées.
6. [ ] Obtenir un environnement de recette isolé (projet distinct ou environnement de test).
7. [ ] Déployer migrations et fonctions uniquement sur cet environnement.
8. [ ] Effectuer la recette navigateur et e-mail.
9. [ ] Examiner les Security Advisors et privilèges avant toute décision de mise en production.

## 7. Décision

**La PR #5 reste en brouillon.** SEC-01 et SEC-02 sont des prérequis de correction avant recette. Aucun merge, aucune migration ni aucun déploiement de production ne doit être effectué à ce stade.


## 8. Correctif conservatoire appliqué sur la branche

Commit `07ab5c1fb3bb25495c587e103fa0825f2f887f68` — `fix(auth): avoid deleting accounts during concurrent member invites`.

Le flux `manage-organization-member` ne supprime désormais plus le compte Auth lorsqu'une étape métier ultérieure échoue. Il conserve le compte pour permettre une reprise administrative, au lieu de risquer de supprimer le compte qu'une requête concurrente vient de rattacher.

**Portée exacte :** c'est une mitigation conservatoire de SEC-01, pas la correction transactionnelle complète. La membership et la fiche apprenant restent écrites en plusieurs appels ; le doublon concurrent peut encore produire un retour d'erreur pour l'une des requêtes. La RPC atomique et les tests de concurrence restent à faire.

**Vérification effectuée :** relecture du fichier sur la branche ; aucune occurrence de `deleteUser(...)` ne subsiste dans cette Edge Function et le commentaire de protection est présent. Le connecteur GitHub n'a retourné aucun workflow pour ce commit ; le correctif n'est donc pas déclaré validé par CI.


## 9. RPC transactionnelle ajoutée — 1er décembre 2026

- Migration : `20261201120000_provision_organization_member_atomique.sql`.
- Edge Function : `manage-organization-member` appelle désormais la RPC unique après résolution du compte Auth.
- Tests ajoutés dans `supabase/tests/branding.sql` : provisionnement apprenant, cohérence de l'agent, privilèges et doublon séquentiel.
- Commits : migration initiale `13f0e3356a141fe519342734f007849233bce686`, durcissement idempotence `8f2a109f335a4065bcc8c717ce05c719dd9c2953`, Edge Function `b94782787d461fed3413df7820191b3a04ef5bf2`, tests idempotence `d5a6e3f4bea39d069f37e9fd5ae10a35368e0e6d`.
- **Non vérifié à ce stade :** exécution réelle de la suite SQL sur PostgreSQL jetable, test simultané avec deux connexions, tests Deno, build, SMTP, navigateur et CI sur ces commits.
- Aucun déploiement Supabase ou Cloudflare ; aucune modification de production.


## 10. Résultat CI et correction du 1er décembre 2026

Le premier passage de validation après ajout de la RPC a confirmé :
- **Succès** du build Next.js et du bundle Cloudflare Worker (run 46562838665).
- **Succès** des tests SQL d'inscription autonome (run 46562838670).
- **Échec** de la validation multi-employeurs (run 46562838663), non pas dans la migration RPC ni dans le typage Deno, mais sur une erreur de syntaxe SQL dans les nouveaux contrôles de `supabase/tests/branding.sql` : délimiteurs dollar-quoted mal formés (`$select ...$` au lieu de `$$select ...$$`).

Correction appliquée dans le commit `b1a1dc5e22986e7b1733813bc6a5df01ae91142b` : restauration des délimiteurs PostgreSQL `$$...$$`. Trois workflows ont été relancés sur ce commit : validation multi-employeurs run 46563284141, build Next.js run 46563284129, tests SQL inscription run 46563284099. Ils sont en cours au moment de cette mise à jour ; aucun résultat final n'est anticipé.

Aucune migration ni Edge Function n'a été déployée sur Supabase de production ; aucune modification de production Cloudflare n'a été demandée.


### Rectification complémentaire des délimiteurs SQL

Le second run de validation (46563284141) a révélé que la première correction automatisée avait également touché les délimiteurs dollar-quoted déjà présents dans le fichier de tests, en les transformant en `$$$...$$$`. Cette anomalie a été corrigée globalement dans le commit `00d72e6e041b373de882998f4b6c49be28013db2` en restaurant les délimiteurs PostgreSQL `$$...$$`. Le run 46563284141 reste donc en échec sur le fichier antérieur au dernier correctif ; le nouveau commit doit encore être validé par un run frais.



## 11. État des correctifs et validations — 1er décembre 2026

### SEC-01 / SEC-02 — provisionnement membre

- La migration `20261201120000_provision_organization_member_atomique.sql` fournit la RPC transactionnelle `public.provision_organization_member(...)`, réservée à `service_role`, avec verrou transactionnel global par compte, puis verrou complémentaire organisation/compte, et reprise idempotente.
- `manage-organization-member` utilise cette RPC ; les écritures membership + fiche apprenant sont dans une transaction SQL unique.
- Le flux `invite-initial-org-admin` ne supprime plus le compte Auth après un échec d'attribution concurrente. Aucun des deux flux d'invitation ne doit supprimer un compte Auth en compensation d'une erreur métier.
- Les tests SQL couvrent le nominal, la liaison agent/fiche, les privilèges et la répétition idempotente. Un script dédié `supabase/tests/provision-concurrency.sh` utilise deux connexions PostgreSQL indépendantes : la première garde la transaction ouverte pendant que la seconde attend le verrou ; le résultat attendu est exactement un membership, une période apprenant active et un agent lié.
- Le test de concurrence est intégré au workflow multi-employeurs après la reconstruction de la base jetable. Il couvre deux invitations administratives simultanées dans le même employeur (idempotence) et une invitation administrative concurrente avec une inscription autonome vers un autre employeur (refus de la seconde affiliation). Résultat : succès dans le run 46584306417.

### SEC-03 — CORS

- Les trois Edge Functions utilisent désormais `supabase/functions/_shared/cors.ts`.
- Origine canonique : `LMS_PUBLIC_URL`. Origines supplémentaires facultatives : `LMS_ALLOWED_ORIGINS`, liste exacte séparée par des virgules.
- Refus HTTP 403 des origines non autorisées, traitement des pré-vols OPTIONS, `Vary: Origin`, aucune valeur générique `*`. Les appels sans en-tête Origin restent possibles pour les usages serveur-à-serveur.
- Tests Deno du helper réussis dans les runs 46583742289 et 46584306417 (étape « Test Edge Function CORS allowlist »).
- Avant tout déploiement des fonctions, définir `LMS_PUBLIC_URL` dans chacune des trois fonctions et, si nécessaire, `LMS_ALLOWED_ORIGINS`. La documentation opérationnelle est dans `supabase/README.md`.

### Résultats CI observés

- Run 46583742289 : typage Deno, tests CORS Deno et helper tenant réussis ; tests SQL de branding exécutés mais échec de 8 assertions sur des délimiteurs nommés mal formés dans le fichier de test.
- Correction ciblée des huit délimiteurs ouvrants `$q$$select` vers `$q$select` dans le commit `08ef2a528720f9bb55c006a300ff24c3b735b473`. Les délimiteurs PostgreSQL du fichier ont été recomptés : `$f$` = 4, `$$` = 76, `$q$` = 16, tous en nombre pair.
- Validation multi-employeurs run 46584306417 : **succès** — typage Deno, tests CORS, helper tenant, migrations PostgreSQL 17, tests RLS/Storage/roles, concurrence même employeur + concurrence inter-employeurs, build Next.js intégré.
- Build séparé run 46584306407 : **succès** — build Next.js et bundle Cloudflare Workers.
- Tests SQL inscription run 46584306434 : **succès**.
- Ces trois résultats concernent le commit de branche `cedc5f26808433fcc1ffd62dac8b5bc90bd3de04`. Ils valident les suites automatisées, pas la recette SMTP ni la recette navigateur.

### Limites inchangées

Aucun déploiement des Edge Functions, aucune migration multi-employeurs appliquée en production, aucun changement SMTP/Auth ou déploiement applicatif de production. La recette navigateur Playwright et les e-mails réels restent à effectuer sur un environnement de recette. PR #5 conservée en brouillon.


## 12. Recette navigateur automatisée — 1er décembre 2026

- Playwright ajouté au projet : `playwright.config.mjs`, `tests/e2e/public-login.spec.mjs` et script `pnpm run test:e2e`.
- Nouveau workflow `.github/workflows/playwright-preview.yml` : attend la disponibilité du portail Cloudflare de la branche puis vérifie la page publique de connexion sans identifiants ni écriture de données.
- Première exécution, run 46592941739 : **succès** — Chromium installé, les deux tests de connexion publique ont passé.
- Réexécution sur le dernier commit `b155a96a83707f9675efe9c7d03765852124e8c0` : run 46593057816 en cours à la dernière vérification.
- Limite : cette recette publique ne valide pas encore l'authentification réelle, les invitations SMTP, ni l'isolation A/B des espaces authentifiés. Ces scénarios nécessitent un jeu de comptes de test et un environnement de recette.
