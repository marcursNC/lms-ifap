# Revue technique ciblée — invitations, callbacks et sécurité multi-employeurs

**Date :** 1er décembre 2026  
**Branche examinée :** `integration/multi-employer-platform`  
**Périmètre :** trois Edge Functions, callback Auth, middleware tenant, migrations et workflows CI.  
**Statut :** revue statique ; ne remplace pas une recette dynamique ni un audit de sécurité externe.

## 1. Éléments vérifiés

Les trois workflows GitHub Actions déclenchés par le commit documentaire `0975991ac2584fea197de0035ec947184666a472` sont terminés avec succès :

| Workflow | Run | Résultat |
|---|---:|---|
| Next.js application build + bundle Cloudflare | 46557009742 | Succès |
| Supabase SQL tests — inscription | 46557009806 | Succès |
| LMS multi-employer validation | 46557009864 | Succès |

Les étapes observées comprennent :
- build Next.js et bundle OpenNext / Cloudflare ;
- tests SQL d'inscription sur PostgreSQL jetable ;
- vérification Deno des trois Edge Functions ;
- tests du helper tenant ;
- rejeu des migrations et tests SQL branding/RLS/Storage ;
- build Next.js.

Cela confirme la validation automatisée du code sur cette révision. Cela ne confirme pas l'envoi réel des e-mails ni le comportement en navigateur avec des comptes réels.

## 2. Contrôles positifs observés

- Les Edge Functions valident le JWT via `auth.getUser(token)` avant les opérations privilégiées.
- La clé service-role est lue côté serveur et n'est pas transmise dans les réponses.
- Les autorisations d'administration sont vérifiées côté serveur dans `organization_members`.
- Un administrateur employeur ne peut pas attribuer le rôle `platform_admin`.
- La fonction de liste limite la lecture au périmètre de l'employeur ou à l'administration centrale.
- Les inscriptions autonomes exigent une adresse e-mail confirmée et l'ouverture explicite des inscriptions.
- Le callback vérifie la cohérence entre le portail tenant et l'organisation portée par les métadonnées.
- Les routes métier sont protégées par l'appartenance active et les règles RLS ; le slug et les en-têtes tenant ne constituent pas une autorisation.
- Les mutations du slug et de l'activation passent par la RPC contrôlée `update_organization_site`.
- La protection du dernier administrateur actif est mise en œuvre au niveau base.

## 3. Points à traiter avant préproduction

### SEC-01 — Concurrence lors d'invitations simultanées

**Fichiers :** `supabase/functions/manage-organization-member/index.ts`, `supabase/functions/invite-initial-org-admin/index.ts`.

Le flux d'invitation crée ou retrouve un compte Auth, vérifie l'appartenance, puis insère la membership. Ces étapes sont réparties entre plusieurs appels réseau et ne constituent pas une seule transaction.

Scénario à tester : deux requêtes simultanées pour la même adresse e-mail et le même employeur. La requête ayant créé le compte Auth peut échouer à l'insertion de membership après que l'autre requête a réussi. Son nettoyage conditionnel peut alors supprimer le compte Auth que l'autre requête vient de rattacher.

**Action recommandée :**
- ajouter un test de concurrence sur deux invitations identiques ;
- rendre le provisionnement idempotent et atomique côté base pour la membership et la fiche apprenant ;
- ne supprimer un compte Auth créé que si aucune membership ni fiche liée n'existe encore, après relecture serveur et avec une stratégie empêchant la course.

**Priorité :** élevée avant ouverture des invitations à grande échelle.

### SEC-02 — Cohérence transactionnelle membership / fiche apprenant

**Fichier :** `supabase/functions/manage-organization-member/index.ts`.

L'insertion de membership et la création ou mise à jour de la fiche apprenant sont réalisées en plusieurs requêtes. Le code tente de compenser les erreurs en supprimant la membership, mais un arrêt du processus entre deux appels peut laisser un état partiel.

**Action recommandée :**
- déplacer le rattachement métier dans une RPC transactionnelle unique appelée par l'Edge Function ;
- conserver dans l'Edge Function uniquement l'authentification, l'invitation Auth et la validation de l'appelant ;
- prévoir une opération de réconciliation idempotente si l'envoi d'e-mail ou le rattachement échoue.

**Priorité :** élevée pour les invitations d'apprenants.

### SEC-03 — Origine CORS

**Fichiers :** les trois Edge Functions.

Les réponses utilisent actuellement `Access-Control-Allow-Origin: *`. Les endpoints exigent un bearer token et contrôlent les droits côté serveur, donc ce réglage n'est pas à lui seul une preuve de contournement. Pour une plateforme publique, il est néanmoins préférable de limiter les origines aux domaines LMS autorisés, y compris les domaines de portails employeurs.

**Action recommandée :**
- établir la liste des origines de production et de préproduction ;
- répondre avec l'origine autorisée correspondante et `Vary: Origin` ;
- refuser les origines non autorisées pour les requêtes navigateur, sans remplacer les contrôles JWT et d'autorisation.

**Priorité :** moyenne, à faire avant exposition publique.

### SEC-04 — Invitations réelles et redirections Auth

**Fichiers :** Edge Functions, callback et configuration Supabase Auth.

Les redirections générées ciblent `/espace/<slug>/auth/callback`. Le code doit être testé avec les modèles d'e-mail, le SMTP et la liste réelle des URL autorisées par Supabase Auth.

**Action recommandée :**
- tester nouvel utilisateur, compte existant, compte non confirmé, lien expiré et renvoi ;
- vérifier que chaque lien revient sur le bon portail ;
- vérifier qu'un lien A ne permet jamais d'entrer dans B ;
- ne jamais utiliser une adresse réelle d'agent pour la recette.

**Priorité :** bloquante pour l'acceptation fonctionnelle.

### SEC-05 — Contrôles d'isolation en navigation

**Fichiers :** `middleware.js`, `app/auth/callback/route.js`, composants tenant-aware.

La revue statique confirme la suppression des en-têtes tenant fournis par le navigateur et leur réinjection après résolution du slug. Il reste à tester en navigateur :
- navigation directe vers les URL d'un autre employeur ;
- session déjà ouverte sur A puis accès à B ;
- accès aux routes d'authentification avec et sans préfixe tenant ;
- retours après confirmation e-mail ;
- liens profonds, rafraîchissement et navigation mobile.

**Priorité :** bloquante pour la recette.

## 4. Limites de cette revue

- Aucun environnement Supabase de préproduction n'a été créé : le branching est indisponible sur le niveau de forfait actuel.
- Aucune Edge Function n'est déployée sur le projet de production.
- Aucune migration du lot multi-employeurs n'a été appliquée à la production.
- Aucun SMTP de test ni parcours d'e-mail réel n'a été exécuté.
- Aucun test Playwright n'a été exécuté dans cette étape.
- Les Security Advisors de production contiennent des avertissements préexistants qui doivent être distingués des objets du nouveau lot après déploiement sur un environnement isolé.

## 5. Plan d'action priorisé

1. [ ] Ajouter un test de concurrence pour les invitations simultanées.
2. [ ] Concevoir une RPC transactionnelle et idempotente pour membership + fiche apprenant.
3. [ ] Ajouter des tests Deno ciblés des trois Edge Functions (JWT absent/invalide, rôle interdit, mauvais employeur, doublon, échec partiel).
4. [ ] Restreindre CORS aux origines autorisées.
5. [ ] Obtenir un environnement de recette isolé : projet Supabase distinct ou environnement de test provisionné par une offre compatible.
6. [ ] Déployer les migrations et fonctions uniquement sur cet environnement.
7. [ ] Effectuer la recette navigateur et e-mail.
8. [ ] Faire examiner les Security Advisors et les privilèges avant toute décision de mise en production.

## 6. Décision

**La PR #5 reste en brouillon.** Les validations automatisées sont vertes, mais les points SEC-01 à SEC-05 doivent être traités ou explicitement acceptés après tests avant fusion et déploiement.

La production doit rester inchangée pendant ces travaux.
