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


## 10. Revue des Edge Functions et préparation du déploiement — 2 décembre 2026

### Sources contrôlées

Les quatre fichiers suivants ont été relus dans l'arbre Git de la branche `integration/multi-employer-platform` au commit `48721fc56100f4b9fa47d3fccdc4e71f1114c405` :

- `supabase/functions/invite-initial-org-admin/index.ts`
- `supabase/functions/manage-organization-member/index.ts`
- `supabase/functions/list-organization-members/index.ts`
- `supabase/functions/_shared/cors.ts`

### Contrôles positifs

- Les trois fonctions n'acceptent que POST et OPTIONS ; les autres méthodes sont refusées.
- Chaque fonction exige un Bearer token et valide l'utilisateur avec `auth.getUser(token)`.
- Les fonctions d'invitation et de gestion vérifient le rôle platform_admin ou org_admin sur l'organisation ciblée.
- L'attribution du rôle platform_admin est réservée à un platform_admin.
- La consultation des membres vérifie le périmètre employeur avant toute lecture via la clé service-role.
- Les liens d'invitation utilisent le callback tenant-aware `/espace/<slug>/auth/callback`.
- La fonction CORS refuse les origines `null` et toute origine non explicitement autorisée ; elle n'accepte que des origines HTTPS (ou localhost HTTP).
- Les opérations métier de rattachement passent par les RPC transactionnelles `assign_initial_organization_admin` et `provision_organization_member`.

### Configuration de secrets nécessaire

Les trois fonctions utilisent les secrets système Supabase `SUPABASE_URL`, la clé publishable/anon et la clé secrète/service-role. Supabase les fournit normalement dans l'environnement Edge Functions du projet.

Les secrets applicatifs à ajouter au seul projet staging sont :

| Nom | Valeur attendue |
|---|---|
| `LMS_PUBLIC_URL` | `https://integration-multi-employer-platform-lms-ifap.marcdelareunion.workers.dev` |
| `LMS_ALLOWED_ORIGINS` | La même origine exacte ; liste séparée par virgules uniquement si une deuxième origine de recette est réellement nécessaire |

Ne pas ajouter de slash final, chemin, joker ou domaine de production. Ne jamais copier la clé service-role dans Cloudflare, GitHub ou Obsidian.

### Décision de déploiement

Le projet staging renvoie encore une liste vide de fonctions Edge. Le déploiement n'est volontairement pas lancé : les secrets CORS ne sont pas vérifiables ni configurables via les actions Supabase actuellement disponibles. Déployer avant leur configuration ferait échouer les appels navigateur et les invitations.

Une fois les deux secrets ajoutés dans Supabase Dashboard > Edge Functions > Secrets, les trois fonctions pourront être déployées sur le projet `fmlhyymjkswthzokotkm`, avec `verify_jwt=true`. Les fonctions valident aussi explicitement le token dans leur code ; le contrôle JWT au niveau passerelle doit rester activé.

### Recette à réaliser après déploiement

1. OPTIONS depuis l'origine de preview autorisée : réponse 204 et en-têtes CORS présents.
2. OPTIONS depuis une origine non autorisée : réponse 403.
3. POST sans token : 401.
4. POST avec token valide mais rôle insuffisant : 403.
5. Lister les membres A avec admin A : succès ; tenter B : 403.
6. Inviter un nouvel utilisateur fictif et vérifier le lien de callback tenant.
7. Rattacher un compte fictif existant et vérifier qu'aucun compte Auth n'est supprimé en cas d'échec métier.
8. Vérifier les journaux Edge et les e-mails de test.

**État à cette date :** revue statique terminée ; secrets à configurer manuellement ; aucune Edge Function déployée ; aucun changement en production.


## 11. Déploiement des Edge Functions en staging — 2 décembre 2026

L'utilisateur a confirmé la présence des deux secrets applicatifs dans Supabase Edge Function Secrets :
- `LMS_PUBLIC_URL`
- `LMS_ALLOWED_ORIGINS`

La capture confirme les noms et l'enregistrement des deux secrets ; leurs valeurs étant masquées, elles n'ont pas pu être relues. Le déploiement a été effectué sur le seul projet staging `fmlhyymjkswthzokotkm`.

Trois fonctions ont été déployées depuis la branche d'intégration, avec le fichier partagé `_shared/cors.ts` inclus dans chaque bundle :

| Fonction | Version | État | Vérification JWT |
|---|---:|---|---|
| `invite-initial-org-admin` | 1 | ACTIVE | Activée |
| `manage-organization-member` | 1 | ACTIVE | Activée |
| `list-organization-members` | 1 | ACTIVE | Activée |

La liste des fonctions a été relue immédiatement après déploiement via l'API Supabase : les trois fonctions apparaissent bien en état `ACTIVE`, avec `verify_jwt=true`.

### Ce qui est confirmé et ce qui reste à tester

**Confirmé :**
- les trois bundles ont été acceptés et déployés ;
- les trois fonctions sont présentes dans le projet staging ;
- la vérification JWT au niveau de la passerelle est activée ;
- le code conserve également sa propre validation du Bearer token et des droits métier.

**Non encore testé :**
- appel HTTP OPTIONS depuis l'origine autorisée et depuis une origine interdite ;
- appels POST avec token absent, invalide et valide ;
- séparation réelle des droits employeur A/B par les endpoints ;
- envoi effectif et réception des invitations e-mail ;
- parcours complet d'approbation et de rattachement.

Le déploiement n'est donc pas assimilé à une recette fonctionnelle réussie. Aucun utilisateur réel n'a été invité et aucune donnée personnelle réelle n'a été créée.

**Garde-fous maintenus :** projet staging uniquement ; aucune modification de production ; PR #5 non fusionnée.


## 12. Première recette des Edge Functions — 2 décembre 2026

### Contrôles réalisés

- Relecture des trois fonctions telles qu'elles sont réellement déployées : versions actives confirmées, `verify_jwt=true`.
- Vérification des bundles : chaque fonction contient son `index.ts` et la dépendance partagée `_shared/cors.ts`.
- Relecture du test unitaire `supabase/functions/_shared/cors_test.ts`. Il couvre :
  - allowlist exacte issue de `LMS_PUBLIC_URL` et `LMS_ALLOWED_ORIGINS` ;
  - autorisation d'une origine déclarée et réponse `Vary: Origin` ;
  - refus d'une origine inconnue et de l'origine opaque `null` ;
  - appels serveur sans en-tête Origin sans ouverture CORS ;
  - rejet d'une valeur de configuration contenant un chemin.
- Consultation des logs Edge du projet staging : aucune invocation de fonction n'est encore visible dans la fenêtre interrogée.

### Limite du test HTTP depuis l'automatisation

Une tentative de recette navigateur a été lancée sur la preview Cloudflare. L'outil navigateur ne permet pas d'exécuter du JavaScript arbitraire dans le contexte de la page ; il n'a donc pas pu envoyer les requêtes `fetch()` OPTIONS/POST. Aucun statut HTTP ni en-tête CORS n'est revendiqué comme testé.

Le smoke test navigateur n'a créé aucune donnée et n'a appelé aucune fonction. Il s'agit d'une limite d'outillage, pas d'un échec des fonctions.

### Résultat honnête à ce stade

| Contrôle | Résultat |
|---|---|
| Trois fonctions actives dans le bon projet | Confirmé |
| JWT obligatoire à la passerelle | Confirmé |
| Dépendance CORS présente dans les bundles | Confirmé |
| Tests unitaires CORS présents dans le dépôt | Confirmé par lecture du code ; exécution non réalisée ici |
| OPTIONS depuis origine autorisée/interdite | À exécuter |
| POST sans token / token invalide | À exécuter |
| Droits réels A/B | À exécuter avec comptes de recette |
| Invitations et e-mails | À exécuter après configuration SMTP sandbox |

### Suite

Pour les tests HTTP, utiliser un terminal disposant de `curl` ou un environnement de test avec accès réseau. Les requêtes OPTIONS et POST sans Authorization sont non destructives. Les tests avec utilisateur doivent attendre la création de comptes fictifs dédiés. Ne pas utiliser de compte réel et ne jamais placer de clé service-role dans une commande client.

**Aucune modification de production ; PR #5 toujours non fusionnée.**


## 13. Résultats du premier smoke test HTTP staging — 2 décembre 2026

Le workflow `Edge Functions staging smoke tests` a exécuté les contrôles suivants sur la fonction staging `list-organization-members` :

- Les 5 tests unitaires CORS passent.
- Le preflight OPTIONS depuis l'origine Cloudflare autorisée passe (HTTP 204 et en-tête allow-origin attendu).
- Le preflight OPTIONS depuis `https://example.com` passe le contrôle de rejet (HTTP 403, sans allow-origin).
- Le POST sans jeton atteint la passerelle Supabase et est rejeté en HTTP 401.

Le job a néanmoins été marqué en échec car le test attendait également l'en-tête CORS sur le POST rejeté. Le contrôle JWT `verify_jwt=true` intercepte cette requête avant le code de la fonction ; l'en-tête CORS personnalisé de la fonction n'est donc pas une attente valide sur cette réponse de passerelle. Le workflow a été corrigé : le POST anonyme vérifie désormais le statut 401, sans exiger cet en-tête.

**À confirmer :** le workflow corrigé doit être rejoué avant de considérer la recette complète comme verte. Les contrôles OPTIONS, eux, sont déjà validés sur le staging réel.

Les tests n'ont créé aucune donnée. La PR #5 reste ouverte et non fusionnée ; aucun changement de production.


## 14. Contrôle approfondi des droits plateforme et cloisonnement employeurs — 2 décembre 2026

### Anomalie détectée et corrigée

La revue de `public.provision_organization(...)` a révélé que le contrôle vérifiait le rôle `platform_admin` mais ne vérifiait pas explicitement `organization_members.is_active`. Un ancien administrateur de plateforme suspendu ne devait plus pouvoir créer un espace employeur.

Correction appliquée au staging uniquement et ajoutée au dépôt :
- migration `20261202000719_require_active_platform_admin_for_provisioning.sql` ;
- le contrôle exige désormais `om.is_active = true` ;
- test de non-régression ajouté à `supabase/tests/branding.sql` avec un profil fictif dont l'appartenance platform_admin est suspendue.

La migration a été appliquée au projet staging `fmlhyymjkswthzokotkm`. La définition SQL relue dans la base confirme la condition `and om.is_active`.

### Renforcement des tests d'isolation

Ajout de tests dans `supabase/tests/branding.sql` :
- l'administrateur A voit les deux membres de A ;
- l'administrateur A ne voit aucun membre de B ;
- l'administrateur B ne voit aucun membre de A ;
- un apprenant de A ne voit aucun membre de B.

Ces contrôles sont exécutés dans une base PostgreSQL jetable par GitHub Actions. Aucun compte ni donnée de test n'est créé dans le staging.

### État des validations

Les workflows GitHub ont été relancés sur le commit `51602aba19c465b654272ff0b0ca2a93ffbfd559`. Au moment de cette mise à jour, les résultats de la validation multi-employeurs, du build, des tests d'inscription et du smoke test Playwright sont encore en cours ; ne pas les considérer comme réussis avant leur conclusion.

**Périmètre :** staging uniquement ; PR #5 non fusionnée ; aucune modification de production.


## 15. Parcours d'accès au portail employeur — tests navigateur ajoutés (2 décembre 2026)

La suite Playwright couvre désormais également le routage du portail employeur, en plus de la connexion publique générale :
- ouverture de `/espace/collectivite-demo/login` ;
- présence du formulaire de connexion sur le portail ;
- conservation de l'URL tenant dans le navigateur après réécriture middleware ;
- refus d'une redirection externe via le paramètre `next`, depuis le contexte employeur.

Ces tests utilisent le portail de démonstration déjà présent en staging. Ils valident le point d'entrée et le cloisonnement de navigation, mais **ne remplacent pas** un test authentifié complet (création d'employeur, invitation réelle, confirmation email, approbation RH et accès agent).

Le dernier lot de tests sur le commit `56a9d3ee4785f07ecf8ae1dc8d12451b03d7cae7` a obtenu cinq workflows réussis. Les nouveaux tests navigateur sont ajoutés dans un commit ultérieur et attendent leur propre exécution CI.

**Limites opérationnelles restantes :** configuration Auth URL, secrets des Edge Functions, SMTP de test et déploiement des Edge Functions sur le projet staging doivent être vérifiés/configurés avant un test réel des invitations. Aucune modification de production.
