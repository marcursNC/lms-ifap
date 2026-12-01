# Audit des phases 1 et 2 — LMS IFAP

> Copie de référence Obsidian — synchronisée depuis le dépôt GitHub.

**Date :** 1er décembre 2026  
**Branche examinée :** `integration/multi-employer-platform`  
**Commit examiné :** `61620cd18538c359605a4720a45972cd57ee94d4`  
**PR :** [#5](https://github.com/marcursNC/lms-ifap/pull/5) — ouverte, en brouillon, non fusionnée  
**Périmètre :** sécurisation de la préproduction (phase 1) et gestion opérationnelle multi-employeurs (phase 2).

> Cet audit est un état des lieux du dépôt et du projet Supabase de staging. La présence d'une page ou d'une table ne prouve pas qu'un parcours complet fonctionne en navigateur. Les tests authentifiés et les échanges e-mail restent indispensables.

## 1. Résumé exécutif

Le socle applicatif de la phase 2 est déjà largement présent dans la branche. Il ne faut pas reconstruire les fonctions existantes : la priorité est maintenant de les configurer en staging, les tester avec des comptes fictifs et corriger les défauts constatés.

La phase 1 est partiellement réalisée :
- projet Supabase staging dédié et sain ;
- 51 migrations alignées avec le dépôt ;
- schéma, RLS, vues et buckets contrôlés ;
- tests SQL transactionnels d'isolation A/B, inscription autonome et provisionnement validés ;
- CI GitHub verte sur le commit examiné ;
- mais Auth/redirects, SMTP sandbox, secrets CORS, Edge Functions et variables Cloudflare staging ne sont pas encore configurés.

## 2. État de la phase 1 — sécurisation du socle

| Élément | État constaté | Suite |
|---|---|---|
| Projet Supabase dédié | Réalisé : `LMS-IFAP-STAGING`, ref `fmlhyymjkswthzokotkm`, Sydney, ACTIVE_HEALTHY | Conserver la séparation avec la production |
| Migrations | 51/51 présentes et alignées ; les 42 versions de production sont couvertes | Ne pas rejouer sans besoin |
| Schéma | 31 tables publiques ; 0 table publique sans RLS ; 60 politiques ; 5 vues ; 5 buckets | Revue ciblée des droits |
| Tests SQL sur staging | Isolation A/B, inscription + approbation, provisionnement employeur/admin exécutés avec rollback | Ajouter les tests HTTP et navigateur |
| CI sur le commit | SQL, Playwright public, build Next.js/Cloudflare et validation multi-employeurs : succès | Maintenir les quatre contrôles obligatoires |
| Edge Functions staging | Aucune fonction déployée dans le projet staging | Bloquant avant les invitations |
| Supabase Auth | URLs de préproduction non configurées | Configurer Site URL et callbacks exacts |
| E-mail | SMTP sandbox non configuré | Configurer et vérifier les modèles/liens |
| Cloudflare staging | Variables propres au staging non vérifiées/configurées | Vérifier l'URL de preview et les variables Supabase |
| Comptes de recette | Aucun jeu de comptes authentifiés complet validé | Créer les comptes fictifs après Auth/SMTP |

### 2.1 Contrôle CI du commit examiné

Les quatre workflows associés au commit `61620cd18538c359605a4720a45972cd57ee94d4` sont terminés avec succès :
- Supabase SQL tests — run [46631462677](https://github.com/marcursNC/lms-ifap/actions/runs/46631462677)
- LMS Playwright preview smoke tests — run [46631462575](https://github.com/marcursNC/lms-ifap/actions/runs/46631462575)
- Next.js application build — run [46631462570](https://github.com/marcursNC/lms-ifap/actions/runs/46631462570)
- LMS multi-employer validation — run [46631462582](https://github.com/marcursNC/lms-ifap/actions/runs/46631462582)

Le Playwright actuel couvre le smoke test public de connexion. Il ne couvre pas encore l'authentification, les droits A/B et les parcours e-mail réels.

### 2.2 Alertes de sécurité staging à examiner

Le contrôle Supabase ne remonte aucune alerte de sévérité critique, mais il reste des avertissements :
- une fonction publique `verify_attestation(uuid)` en `SECURITY DEFINER`, exécutable par `anon` ; vérifier le périmètre exact des données retournées et les privilèges attendus ;
- 25 RPC en `SECURITY DEFINER` exécutables par `authenticated` selon le linter ; examiner chaque fonction selon son usage et ses contrôles d'identité/périmètre, sans révocation globale aveugle ;
- six politiques RLS qui réévaluent les fonctions Auth par ligne ; optimisation possible avec `(select auth.uid())` lorsque cela est sûr ;
- politiques permissives multiples et index redondants à examiner.

Aucun correctif automatique n'est appliqué : chaque modification doit être justifiée par les usages, testée et documentée.

## 3. État de la phase 2 — gestion opérationnelle

L'inventaire du dépôt recense notamment les routes applicatives suivantes :

| Domaine | Éléments présents dans le dépôt | Validation restante |
|---|---|---|
| Employeurs | Administration des organisations, espaces par slug, identité visuelle | Parcours navigateur A/B, création et suspension |
| Membres | Administration des membres, invitations, rôles, rattachement, suspension/réactivation ; trois Edge Functions dans le dépôt | Déployer en staging puis tester les e-mails et actions |
| Agents | Annuaire, fiches, recherche, filtres, import CSV RH | Tester les imports, doublons, rattachements et droits réels |
| Inscription | `/register`, inscription par employeur, callback Auth, file RH, réglages d'inscription | Tester confirmation, expiration, approbation et refus |
| Formations | Catalogue, création, édition, contenus et ressources | Tester visibilité IFAP/privée et cloisonnement |
| Déploiements | Gestion des déploiements de formation | Tester diffusion à un ou plusieurs employeurs |
| Sessions | Liste, création, détail, modalités, capacité, présences | Tester inscriptions, listes, présence et annulation |
| Apprenants | Espace agent, catalogue, cours, historique | Tester parcours complet avec comptes authentifiés |
| Évaluations | Éditeur, questions, tentatives, réponses et suivi | Tester notation, correction et règles d'achèvement |
| SCORM | Import, lecteur, runtime, tentatives et progression | Tester sur les deux services Cloudflare et vérifier les accès fichiers |
| Attestations | Génération et vérification publique par jeton | Tester PDF, QR/URL et révocation |
| Reporting | Dashboard et rapport hebdomadaire | Vérifier les périmètres employeur et exports |

### 3.1 Fonctions déjà présentes à ne pas reconstruire

- Portails employeurs tenant-aware via `/espace/<slug>`.
- Branding par employeur : logo, couleurs, message et paramètres d'accès.
- Administration centrale des employeurs et désignation du premier administrateur.
- Gestion des membres par employeur : invitation, compte existant, rôles, suspension et réactivation.
- Inscription autonome, confirmation e-mail, approbation RH et réutilisation d'une fiche agent.
- Import CSV d'agents et annuaire RH.
- Catalogue IFAP, formations réservées, déploiements et sessions.
- Évaluations, espace apprenant, suivi SCORM et attestations.
- Intégration de présence Teams déjà amorcée.

La priorité de phase 2 est donc une recette opérationnelle complète, puis des corrections ciblées. Toute nouvelle fonctionnalité doit être ajoutée seulement après avoir vérifié qu'elle n'existe pas déjà dans le code et le schéma.

## 4. Plan d'exécution — ordre de travail

### Phase 1 — terminer l'environnement de recette
1. Accéder au tableau de bord Supabase avec la session du propriétaire.
2. Configurer les URL Auth de staging uniquement : Site URL, `/auth/callback` et redirections tenant-aware exactes.
3. Configurer les secrets CORS sur le seul projet staging : `LMS_PUBLIC_URL` et `LMS_ALLOWED_ORIGINS`.
4. Déployer les trois Edge Functions sur le seul projet staging :
   - `invite-initial-org-admin`
   - `manage-organization-member`
   - `list-organization-members`
5. Configurer un SMTP sandbox et vérifier les modèles d'invitation/confirmation.
6. Configurer et vérifier les variables du Worker Cloudflare de préproduction, sans toucher aux variables de production.
7. Créer les comptes fictifs IFAP, employeurs A/B, formateur, agents et compte Auth préexistant.
8. Lancer la recette Playwright authentifiée et archiver les preuves expurgées.

### Phase 2 — recette fonctionnelle et corrections
1. Portails, branding et refus d'accès à un employeur inconnu/suspendu.
2. Invitation d'un nouvel utilisateur et rattachement d'un compte existant.
3. Gestion des rôles, suspension/réactivation et protection du dernier administrateur.
4. Inscription autonome, confirmation e-mail, attente RH, approbation et refus.
5. Import CSV : format, taille, doublons, rapport d'erreurs et rattachement à la fiche existante.
6. Création d'une formation, portée IFAP/privée, déploiement et inscription.
7. Création de session, capacité, roster, présence manuelle et synchronisation Teams si configurée.
8. Parcours apprenant, évaluation, SCORM, achèvement, attestation et reporting.
9. Contrôles croisés A/B par URL directe, API, Storage et RLS.

## 5. Critères de sortie

La phase 1 est terminée lorsque :
- Auth et callbacks redirigent exclusivement vers les URL de staging autorisées ;
- les trois Edge Functions répondent correctement avec CORS strict ;
- les e-mails de test sont reçus et leurs liens fonctionnent ;
- le Worker staging utilise exclusivement le projet Supabase staging ;
- les comptes fictifs sont opérationnels.

La phase 2 est validée lorsque :
- tous les scénarios critiques de la matrice de recette sont exécutés ;
- aucun accès croisé entre employeurs n'est possible ;
- les parcours métier critiques réussissent de bout en bout ;
- les erreurs bloquantes sont corrigées et les tests de non-régression passent ;
- les preuves et résultats sont consignés.

## 6. Garde-fous permanents

- Ne pas fusionner la PR #5 sans revue et accord explicite.
- Ne pas appliquer les migrations multi-employeurs à la production.
- Ne pas déployer d'Edge Function ni modifier Auth, SMTP ou variables de production.
- Ne pas importer de données personnelles réelles dans le staging.
- Ne jamais consigner de mot de passe, jeton ou secret dans GitHub ou Obsidian.
- Toute migration ou correction doit être versionnée, testée sur staging et documentée.


## 7. Contrôle complémentaire de configuration locale — 2 décembre 2026

Une inspection directe de `.env.example` a révélé que `NEXT_PUBLIC_SUPABASE_URL` pointait par défaut vers le projet de production (`yzrzcidecfojywfvnvtr`). Ce défaut pouvait conduire un développeur à lancer des essais locaux contre la production par inadvertance.

Correction appliquée sur la branche d'intégration uniquement :
- remplacement de l'URL de production par un placeholder `YOUR_STAGING_PROJECT_REF` ;
- indication explicite du projet staging attendu (`fmlhyymjkswthzokotkm`) ;
- remplacement de la clé publique par un placeholder de staging ;
- suppression de la déclaration en double de `SUPABASE_SERVICE_ROLE_KEY` ;
- maintien des secrets côté serveur et hors dépôt.

Cette modification ne change aucune variable Cloudflare, aucun secret Supabase et aucun réglage de production. Elle ne configure pas automatiquement l'environnement : les valeurs staging doivent être injectées dans l'environnement local ou le Worker de préproduction par les canaux sécurisés.

## 8. État opérationnel confirmé — 2 décembre 2026

Le contrôle via l'API Supabase confirme :
- projet `LMS-IFAP-STAGING` : `ACTIVE_HEALTHY`, PostgreSQL 17.12, région `ap-southeast-2` ;
- 31 tables publiques recensées, toutes avec RLS activé ;
- 2 organisations de démonstration et 2 espaces/brandings initiaux ;
- aucune Edge Function déployée à ce stade.

Les captures TinyFish montrent que le domaine `supabase.com` est bien capturé (13 cookies) et que le tableau de bord affiche les projets de l'organisation. Le statut de capture n'est pas une preuve de connexion réutilisable par l'automatisation.

La tentative de vérification navigateur TinyFish n'a pas démarré, le solde du wallet étant négatif (`-0,36 USD`). Aucun crédit n'a été ajouté et aucune tentative payante supplémentaire n'a été lancée.

### Prochaine séquence sûre

1. Vérifier les paramètres Auth et les URL de redirection dans le dashboard du seul projet staging.
2. Déterminer les origines exactes de la preview Cloudflare et renseigner les secrets CORS staging.
3. Déployer les trois Edge Functions uniquement après validation des secrets et de leurs dépendances.
4. Configurer un SMTP de test, puis réaliser les invitations avec des adresses fictives.
5. Exécuter les tests Playwright authentifiés et la matrice d'isolation A/B.

**Garde-fou :** aucune modification de production, aucune fusion de la PR #5, aucun déploiement Edge Functions tant que la configuration CORS staging n'est pas prête.


## 9. Vérification du routage Auth et préparation de la configuration — 2 décembre 2026

### Contrôles du projet Supabase staging

- Projet confirmé : `LMS-IFAP-STAGING`, ref `fmlhyymjkswthzokotkm`, statut `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- URL API confirmée : `https://fmlhyymjkswthzokotkm.supabase.co`.
- Une clé publishable active existe pour ce projet ; sa valeur n'est volontairement pas reproduite dans la documentation.
- Aucune Edge Function n'est encore déployée.

### Callback applicatif vérifié dans le code

Le dépôt contient un seul handler Next.js : `app/auth/callback/route.js`.

Le middleware :
- reconnaît les URL `/espace/<slug>/...` ;
- vérifie que l'espace existe et est actif ;
- réécrit en interne le chemin tenant vers le handler correspondant ;
- transmet le slug d'employeur dans un en-tête serveur ;
- laisse passer publiquement `/auth/callback` dans le contexte tenant.

Les Edge Functions construisent les liens d'invitation avec :
`/espace/<slug>/auth/callback`.

Il faut donc autoriser dans Supabase Auth les deux formes de callback du Worker de recette :
- `https://integration-multi-employer-platform-lms-ifap.marcdelareunion.workers.dev/auth/callback`
- `https://integration-multi-employer-platform-lms-ifap.marcdelareunion.workers.dev/espace/*/auth/callback`

Site URL à utiliser pour les tests : `https://integration-multi-employer-platform-lms-ifap.marcdelareunion.workers.dev`.

Ne pas autoriser de joker sur l'ensemble du domaine `workers.dev`. La preview par commit est éphémère ; privilégier l'URL stable de la preview de branche pour les tests Auth.

La documentation Supabase confirme que les URL de redirection doivent correspondre à la Redirect URL allow list et que `*` ne traverse pas les séparateurs `/` ou `.`. Le joker de chemin ci-dessus est donc volontairement limité au segment de slug. Référence : https://supabase.com/docs/guides/auth/redirect-urls

### Limite d'exécution constatée

Les outils Supabase disponibles permettent de lire le projet, les clés publiques, les migrations et les Edge Functions, mais ne proposent pas d'action pour modifier la configuration Auth (Site URL / Redirect URLs), le SMTP ou les secrets Edge Functions. La session navigateur Supabase n'est pas encore exploitable par l'automatisation.

En conséquence :
- aucun réglage Auth ou SMTP n'a été modifié ;
- aucun secret n'a été ajouté ;
- aucune Edge Function n'a été déployée ;
- aucune clé, même publishable, n'est consignée dans Git ou Obsidian.

### Ordre de configuration manuel dans le dashboard staging

1. Ouvrir le projet `LMS-IFAP-STAGING` (vérifier impérativement le Project Ref `fmlhyymjkswthzokotkm`).
2. Dans Authentication > URL Configuration, définir la Site URL sur l'URL de preview de branche ci-dessus.
3. Ajouter les deux Redirect URLs précises listées dans cette section.
4. Enregistrer, puis vérifier que la production conserve ses propres URL.
5. Configurer ensuite les secrets Edge Functions `LMS_PUBLIC_URL` et `LMS_ALLOWED_ORIGINS` dans le projet staging, avec l'origine de preview exacte.
6. Déployer les fonctions seulement après validation des secrets et du modèle e-mail.

La configuration SMTP sandbox et les modèles d'e-mail restent un chantier séparé ; aucune adresse réelle d'agent ne doit être utilisée pour la recette.
