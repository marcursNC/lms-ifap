---
title: Revue technique sécurité — LMS multi-employeurs
aliases:
  - Audit statique invitations et tenants
tags:
  - LMS-IFAP
  - sécurité
  - revue-code
  - multi-employeurs
status: en-cours
date: 2026-12-01
---

# Revue technique sécurité — LMS multi-employeurs

## Référence
- Branche : `integration/multi-employer-platform`
- PR : [#5](https://github.com/marcursNC/lms-ifap/pull/5)
- Rapport détaillé : [[../revue-technique-securite-multi-employeurs]]

## Validation CI observée
- [x] Build Next.js + bundle Cloudflare — run 46557009742
- [x] Tests SQL inscription — run 46557009806
- [x] Validation multi-employeurs, Deno, PostgreSQL 17, RLS/Storage et build — run 46557009864

Ces résultats concernent le commit `0975991ac2584fea197de0035ec947184666a472`. Ils ne valident pas automatiquement les commits documentaires suivants et ne constituent pas une recette réelle des e-mails ou du navigateur.

## Points identifiés

- [ ] **SEC-01 — Course critique possible sur les invitations :** deux requêtes pour le même e-mail peuvent toutes deux constater l'absence de membership. Si la requête ayant créé le compte Auth perd la course d'insertion, son `deleteUser` peut supprimer le compte que l'autre requête vient de rattacher.
- [ ] **SEC-02 — Atomicité :** membership et fiche apprenant sont écrites en plusieurs appels. Les compensations peuvent elles-mêmes toucher le travail d'une requête concurrente.
- [ ] **SEC-03 — CORS :** remplacer l'origine générique par une liste d'origines autorisées.
- [ ] **SEC-04 — E-mails :** tester invitations, confirmations, expirations et redirections sur SMTP de recette.
- [ ] **SEC-05 — Isolation navigateur :** tester l'accès croisé A/B, les liens profonds et les callbacks avec Playwright.

## Correction proposée SEC-01 / SEC-02

1. Ne pas supprimer un compte Auth sur la seule base de `createdByInvitation` après un échec de rattachement.
2. Créer une RPC privilégiée qui effectue dans une transaction unique : verrouillage organisation/utilisateur, contrôle du doublon, insertion de membership et création/mise à jour de la fiche apprenant.
3. Sérialiser les appels concurrents avec `pg_advisory_xact_lock` ou un verrou de ligne.
4. Réserver l'exécution de la RPC à `service_role` ; révoquer `PUBLIC`, `anon` et `authenticated`, définir `search_path = ''` et qualifier les objets.
5. En cas d'échec, conserver le compte Auth et permettre une reprise idempotente.

Tests indispensables : deux connexions indépendantes invitant le même e-mail, deux employeurs différents, profil RH précréé, compte déjà membre, échec après création Auth et vérification qu'aucune autre requête ne voit son compte ou sa membership supprimé.

## Environnement
Le branching Supabase n'est pas disponible sur le niveau de forfait actuel. Aucun changement n'a été apporté à la production. Aucun test SMTP ou navigateur réel n'a été réalisé.

## Décision
PR #5 conservée en brouillon. SEC-01 et SEC-02 doivent être corrigés avant la recette. Pas de fusion ni déploiement production.


## Correctif conservatoire appliqué
- [x] Commit `07ab5c1fb3bb25495c587e103fa0825f2f887f68` : suppression des suppressions automatiques de comptes Auth dans `manage-organization-member`, afin d'éviter qu'une requête concurrente efface le compte qu'une autre vient de rattacher.
- [x] RPC `public.provision_organization_member(...)` ajoutée dans `20261201120000_provision_organization_member_atomique.sql` : verrou org/compte, contrôle du compte Auth, réutilisation ou création de la fiche apprenant, insertion membership dans une transaction.
- [x] Edge Function `manage-organization-member` basculée vers cet appel unique ; aucune suppression compensatoire de compte Auth.
- [x] Tests SQL ajoutés : cas nominal, cohérence `agents`/`learners`, privilèges et reprise idempotente sans doublon.
- [ ] Test de concurrence à deux connexions indépendantes : non réalisé.
- [ ] Exécuter la suite SQL, tests Deno et build sur les commits récents ; aucun résultat CI n'est encore confirmé.

### Références des commits
- Migration initiale : `13f0e3356a141fe519342734f007849233bce686`
- Durcissement idempotence : `8f2a109f335a4065bcc8c717ce05c719dd9c2953`
- Edge Function : `b94782787d461fed3413df7820191b3a04ef5bf2`
- Tests : `d5a6e3f4bea39d069f37e9fd5ae10a35368e0e6d`

**Limites :** l'appel Auth et l'envoi du courriel ne font pas partie de la transaction SQL. En cas d'échec RPC, le compte Auth est conservé sans membership et peut être repris. Aucun déploiement production.


## CI — correction des tests SQL (1er décembre 2026)

- Build Next.js/Cloudflare du premier passage : succès (46562838665).
- Tests SQL inscription : succès (46562838670).
- Validation multi-employeurs : échec sur une faute de quoting dans les assertions de `branding.sql`, alors que le typage Deno avait réussi.
- Correction du quoting PostgreSQL dans le commit `b1a1dc5e22986e7b1733813bc6a5df01ae91142b`.
- Nouveaux runs en cours : 46563284141 (validation), 46563284129 (build), 46563284099 (inscription). Résultats à confirmer.
- Aucun déploiement production.


- Le run de validation suivant a révélé une seconde anomalie de quoting introduite par la correction précédente (délimiteurs `$$$` au lieu de `$$`). Restaurée dans le commit `00d72e6e041b373de882998f4b6c49be28013db2`. Le run en échec correspond à l'ancien commit ; validation fraîche encore attendue.



## État des correctifs — 1er décembre 2026

### SEC-01 / SEC-02 — provisionnement transactionnel
- [x] RPC `public.provision_organization_member(...)` transactionnelle, verrou global par compte partagé avec l'inscription autonome, verrou complémentaire organisation/compte, idempotence, exécution réservée à `service_role`.
- [x] `manage-organization-member` utilise la RPC ; membership et fiche apprenant sont créées dans la même transaction.
- [x] `invite-initial-org-admin` ne supprime plus un compte Auth si l'attribution concurrente échoue.
- [x] Tests SQL du nominal, de la cohérence agent/fiche, des privilèges et de la reprise idempotente.
- [x] Script de concurrence à deux sessions indépendantes ajouté : `supabase/tests/provision-concurrency.sh`.
- [x] Tests de concurrence réussis dans le run 46584306417 : deux invitations même employeur idempotentes ; invitation admin + inscription autonome concurrentes entre deux employeurs, avec une seule affiliation active.

### SEC-03 — CORS
- [x] Helper partagé `supabase/functions/_shared/cors.ts` : allowlist exacte issue de `LMS_PUBLIC_URL` et de `LMS_ALLOWED_ORIGINS`.
- [x] OPTIONS, `Vary: Origin`, refus 403 des origines non autorisées, aucune origine `*`.
- [x] Appels sans Origin compatibles serveur-à-serveur.
- [x] Tests Deno réussis dans les runs 46583742289 et 46584306417.
- [ ] Configurer `LMS_PUBLIC_URL` (et si besoin `LMS_ALLOWED_ORIGINS`) avant déploiement des trois Edge Functions.

### CI et reste à faire
- Le run 46583742289 a réussi le typage Deno, les tests CORS et le helper tenant, mais la suite SQL a révélé huit assertions contenant un délimiteur ouvrant nommé mal formé.
- Correction ciblée dans le commit `08ef2a528720f9bb55c006a300ff24c3b735b473`. La validation multi-employeurs run 46584306417, le build séparé run 46584306407 et les tests SQL d'inscription run 46584306434 sont désormais tous réussis sur le commit `cedc5f26808433fcc1ffd62dac8b5bc90bd3de04`.
- [ ] Recette navigateur Playwright multi-employeurs.
- [ ] Recette SMTP : invitations, confirmations, renvois et callbacks tenant-aware.
- [ ] Revue Security Advisors en environnement isolé.

**Sécurité de production :** aucune migration de ce lot appliquée, aucune Edge Function déployée et aucune configuration Auth/SMTP modifiée. PR #5 reste en brouillon.


### Recette navigateur automatisée — 1er décembre 2026
- [x] Playwright ajouté au projet : `playwright.config.mjs`, `tests/e2e/public-login.spec.mjs`, script `pnpm run test:e2e`.
- [x] Workflow `.github/workflows/playwright-preview.yml` : attend le portail Cloudflare de la branche puis vérifie la page publique de connexion sans identifiants ni modification de données.
- [x] Première exécution run 46592941739 : succès (installation Chromium et deux tests de connexion publique).
- [ ] Réexécution sur le dernier commit `b155a96a83707f9675efe9c7d03765852124e8c0` : run 46593057816 en cours à la dernière vérification.
- Limite : cette recette n'exerce pas encore l'authentification réelle, les invitations e-mail ni l'isolation A/B des espaces authentifiés.
