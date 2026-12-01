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

Le flux actuel appelle Auth pour créer ou retrouver le compte, lit les memberships, insère la membership, puis crée/met à jour la fiche apprenant. Le traitement n'est pas idempotent et le nettoyage utilise des suppressions non protégées par une transaction commune.

**Scénario concret :**
1. La requête A crée le compte Auth et reçoit `createdByInvitation = true`.
2. La requête B, exécutée presque simultanément pour le même e-mail, retrouve ce compte existant.
3. A et B vérifient toutes deux qu'aucune membership n'existe.
4. B insère la membership et poursuit la création de la fiche apprenant.
5. A tente la même insertion ; la contrainte unique la fait échouer.
6. A exécute alors `deleteUser(invitedUser.id)`. Cette suppression peut supprimer le compte que B vient de rattacher, avec les effets de cascade associés.

Le nettoyage des chemins d'erreur peut aussi supprimer une membership par couple organisation/utilisateur sans prouver qu'elle a été créée par la requête qui la supprime. Le risque n'est donc pas théorique : l'Edge Function contient un mécanisme de compensation qui ne possède pas l'information de propriété nécessaire pour annuler sans toucher le travail concurrent.

**Correction recommandée :**
- ne jamais supprimer un compte Auth sur la seule base du booléen local `createdByInvitation` après une erreur de rattachement ;
- déplacer la vérification du doublon, le verrouillage, l'insertion de membership et la création/mise à jour de la fiche apprenant dans une seule RPC transactionnelle ;
- sérialiser les opérations sur le couple organisation/utilisateur avec `pg_advisory_xact_lock` (ou un verrou de ligne équivalent) ;
- faire retourner à la RPC un résultat explicite : créé, déjà membre, ou conflit métier ;
- en cas d'échec de la RPC, conserver le compte Auth et permettre une reprise idempotente depuis l'administration. Un compte Auth sans membership est préférable à la suppression d'un compte qu'une requête concurrente a déjà utilisé.

La RPC privilégiée devra être inaccessible à `anon` et `authenticated`, avec `EXECUTE` accordé uniquement à `service_role`, un `search_path = ''` et des noms de tables qualifiés. Revoir les droits effectifs après migration avec les Security Advisors.

**Priorité : bloquante avant ouverture générale de la gestion des membres.**

### SEC-02 — Atomicité membership / fiche apprenant

**Fichier :** `supabase/functions/manage-organization-member/index.ts`.

L'insertion de membership et la création ou mise à jour de la fiche apprenant sont plusieurs appels réseau. Un arrêt de l'Edge Function entre ces appels peut laisser un rattachement incomplet. Les compensations actuelles sont elles-mêmes exposées aux courses.

**Correction recommandée :**
- traiter membership + fiche apprenant dans la même transaction PostgreSQL ;
- conserver dans l'Edge Function l'authentification, le contrôle du rôle de l'appelant et l'envoi/récupération du compte Auth ;
- prévoir une reprise idempotente après incident d'envoi d'e-mail ou d'écriture ;
- conserver les déclencheurs existants de liaison `agents` / `learners` et les tester explicitement.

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
