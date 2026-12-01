---
title: Recette de préproduction — LMS multi-employeurs
aliases:
  - Plan de recette LMS multi-tenant
tags:
  - LMS-IFAP
  - recette
  - préproduction
  - multi-employeurs
status: à-faire
date: 2026-12-01
---

# Recette de préproduction — LMS multi-employeurs

> [!warning] Garde-fou
> Ne pas utiliser la base, les comptes, les e-mails ou les données de production pour cette recette. La validation CI ne vaut pas recette navigateur réelle.

## Référence technique

- Dépôt : `marcursNC/lms-ifap`
- Branche : `integration/multi-employer-platform`
- PR : [#5 — convergence multi-employeurs, invitations et inscriptions](https://github.com/marcursNC/lms-ifap/pull/5)
- Plan détaillé : [[../recette-preproduction-multi-employeurs]]

## État constaté le 1er décembre 2026

- Projet Supabase LMS-IFAP : actif, PostgreSQL 17.
- Dernière migration de production : `20261129185211_lot2_espace_agent`.
- Migrations multi-employeurs et inscription autonome : absentes de la production.
- Edge Functions déployées : aucune.
- Tests automatisés de la branche d'intégration : réussis.
- Recette navigateur et e-mails réels : non réalisées.
- Aucun environnement de préproduction actif n'a été identifié dans l'accès connecté.

## Pré-requis bloquant

- [ ] Identifier ou créer un environnement Supabase de test isolé.
- [ ] Déployer les migrations de la branche sur cet environnement.
- [ ] Déployer les trois Edge Functions.
- [ ] Configurer les secrets serveur, SMTP de test et URL Auth.
- [ ] Déployer le bundle Cloudflare sur une cible de préproduction.

## Profils de recette

| Profil | Rôle |
|---|---|
| IFAP-Test | `platform_admin` |
| Employeur-A-Admin | `org_admin` A |
| Employeur-A-Formateur | `trainer` A |
| Employeur-A-Agent | `learner` A |
| Employeur-B-Admin | `org_admin` B |
| Agent-Sans-Affiliation | Auth confirmé, sans affiliation |

## Liste de contrôle

### Portails et identité visuelle
- [ ] Branding indépendant entre A et B.
- [ ] Isolation des modifications par employeur.
- [ ] Suspension d'un portail vérifiée.
- [ ] Navigation et redirections tenant-aware vérifiées sur desktop et mobile.

### Membres et invitations
- [ ] Invitation d'un nouvel utilisateur.
- [ ] Rattachement d'un compte existant.
- [ ] Changement de rôle contrôlé.
- [ ] Suspension/réactivation locale à l'employeur.
- [ ] Protection du dernier administrateur.
- [ ] Impossibilité d'attribuer `platform_admin` depuis un employeur.
- [ ] Absence de fuite de données entre employeurs.

### Inscription et RH
- [ ] Inscriptions fermées par défaut.
- [ ] Formulaire général et formulaire portail.
- [ ] Confirmation e-mail obligatoire.
- [ ] Validation par administrateur autorisé uniquement.
- [ ] Rattachement à une fiche RH préexistante sans doublon.
- [ ] Blocage des affiliations multiples ambiguës.
- [ ] Transfert d'employeur avec conservation de `agent_id` et de l'historique.
- [ ] Approbation automatique désactivée par défaut.

### Non-régression pédagogique
- [ ] Catalogue, sessions et inscriptions.
- [ ] Évaluations et attestations.
- [ ] Lancement et suivi SCORM.
- [ ] Liens profonds et redirections après authentification.
- [ ] Interface mobile.

### Sécurité
- [ ] Tests RLS et Storage.
- [ ] Vérification des fonctions `SECURITY DEFINER`.
- [ ] Aucun secret dans le bundle client.
- [ ] Security Advisors examinés après migration.
- [ ] Vérification des journaux Auth, Edge Functions et SMTP.

## Critères d'acceptation

La mise en production ne peut être proposée que si les parcours critiques sont réussis, les e-mails réels vérifiés, les quatre profils métier (agent, formateur, administrateur employeur, IFAP) validés, l'isolation inter-employeurs démontrée et les alertes de sécurité examinées.

## Décision de mise en production

- [ ] Revue finale PR #5.
- [ ] Accord de fusion.
- [ ] Plan de déploiement et retour arrière.
- [ ] Migrations puis Edge Functions puis configuration Auth/SMTP puis Cloudflare.
- [ ] Vérifications post-déploiement.
- [ ] Activation progressive des employeurs.

**Règle :** la validation automatisée ne vaut ni autorisation de fusion ni autorisation de déploiement.
