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

L'inscription autonome est désactivée par défaut pour toutes les organisations existantes et nouvelles. Il faut activer explicitement chaque employeur après validation de son mode d'inscription. L'écran d'administration de ce paramètre reste à développer ; pendant le pilote, l'activation peut être réalisée par une opération administrative contrôlée dans Supabase.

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
