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
