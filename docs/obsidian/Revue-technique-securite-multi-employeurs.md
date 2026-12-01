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

Ces résultats ne constituent pas une recette réelle des e-mails ou du navigateur.

## Points identifiés

- [ ] **SEC-01 — Concurrence des invitations :** deux requêtes simultanées peuvent créer une course entre la création Auth, l'insertion de membership et le nettoyage d'un compte nouvellement créé.
- [ ] **SEC-02 — Atomicité :** membership et fiche apprenant sont écrites en plusieurs appels ; prévoir une RPC transactionnelle idempotente.
- [ ] **SEC-03 — CORS :** remplacer l'origine générique par une liste d'origines autorisées.
- [ ] **SEC-04 — E-mails :** tester les vraies invitations, confirmations, expirations et redirections sur SMTP de test.
- [ ] **SEC-05 — Isolation navigateur :** tester l'accès croisé A/B, les liens profonds et les callbacks avec Playwright.

## Environnement
Le branching Supabase n'est pas disponible sur le niveau de forfait actuel. Aucun changement n'a été apporté à la production. Il faut choisir un environnement isolé avant la recette réelle.

## Décision
PR #5 conservée en brouillon. Pas de fusion ni déploiement production avant traitement des points critiques et recette.
