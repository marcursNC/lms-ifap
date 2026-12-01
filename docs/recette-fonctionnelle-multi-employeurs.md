# Recette fonctionnelle multi-employeurs — LMS IFAP

> Document de préparation de recette. À exécuter exclusivement sur un environnement de préproduction isolé. Ne pas utiliser les comptes ou données de production.

## 1. Préconditions techniques

- Projet Supabase de préproduction distinct de la production.
- Migrations de la branche `integration/multi-employer-platform` appliquées dans l'ordre.
- Edge Functions `invite-initial-org-admin`, `manage-organization-member` et `list-organization-members` déployées en préproduction.
- Variables Edge Functions configurées :
  - `LMS_PUBLIC_URL` : origine publique de la LMS de préproduction, sans chemin.
  - `LMS_ALLOWED_ORIGINS` : origines additionnelles explicites si nécessaire.
- URL de redirection Auth autorisées pour les parcours de préproduction : `/auth/callback` et les routes tenant-aware correspondantes.
- SMTP de test opérationnel (boîte de réception de test ou fournisseur sandbox).
- Deux employeurs distincts, A et B, avec slugs et branding différents.
- Comptes dédiés, sans réutilisation d'identifiants réels :
  - administrateur central IFAP ;
  - administrateur employeur A ;
  - administrateur employeur B ;
  - formateur A ;
  - agent A ;
  - agent sans affiliation ;
  - agent existant à rattacher.

Aucun secret, mot de passe ou jeton ne doit être inscrit dans ce document, dans le dépôt ou dans le coffre Obsidian synchronisé.

## 2. Matrice de recette

| ID | Profil | Scénario | Résultat attendu | Statut |
|---|---|---|---|---|
| PUB-01 | Visiteur | Ouvrir `/login` | Formulaire public complet, champs obligatoires | Automatisé — Playwright |
| PUB-02 | Visiteur | Ouvrir `/espace/<slug-A>/login` | Logo, nom, message et couleurs de A | À exécuter |
| PUB-03 | Visiteur | Ouvrir un slug inexistant ou désactivé | Réponse 404, aucune fuite d'informations | À exécuter |
| INS-01 | Agent sans compte | Créer un compte depuis l'inscription générale | Compte créé, e-mail de confirmation envoyé, aucune affiliation privilégiée | À exécuter |
| INS-02 | Agent sans compte | Confirmer l'e-mail depuis le message reçu | Callback valide, demande de rattachement enregistrée | À exécuter |
| INS-03 | Agent | Tenter d'accéder à l'espace avant approbation RH | Redirection vers la page d'attente, pas d'accès aux cours | À exécuter |
| INS-04 | RH A | Approuver l'inscription | Une affiliation A et une fiche apprenant liée au même compte | À exécuter |
| INS-05 | Agent déjà créé | Demander son rattachement à A | Compte Auth et historique conservés, demande soumise à validation | À exécuter |
| ADM-01 | Admin central | Créer un employeur C | Organisation, slug, branding et URL initialisés | À exécuter |
| ADM-02 | Admin central | Inviter le premier admin de C | Invitation reçue, compte rattaché, rôle org_admin | À exécuter |
| ADM-03 | Admin A | Inviter un compte existant | Aucun nouveau compte Auth inutile, identifiants inchangés | À exécuter |
| ADM-04 | Admin A | Modifier le rôle d'un membre A | Rôle modifié selon les permissions autorisées | À exécuter |
| ADM-05 | Admin A | Suspendre puis réactiver un membre A | Accès A suspendu/rétabli sans toucher aux autres affiliations | À exécuter |
| ISO-01 | Admin A | Accéder aux membres, formations et données de B | Accès refusé ou données invisibles | À exécuter |
| ISO-02 | Formateur A | Tenter d'ouvrir une route d'administration A | Accès refusé | À exécuter |
| ISO-03 | Agent A | Tenter d'accéder à un espace B par URL directe | HTTP 403 ou refus applicatif, aucune donnée B | À exécuter |
| ISO-04 | Compte multi-affilié autorisé | Ouvrir A puis B | Chaque espace ne présente que son contexte et ses données autorisées | À exécuter |
| AUTH-01 | Agent | Utiliser un lien de confirmation expiré | Message explicite, possibilité de reprendre le parcours | À exécuter |
| AUTH-02 | Agent | Revenir d'un callback avec `next` externe | Redirection limitée à une destination interne sûre | Tests unitaires du helper ; recette navigateur à faire |
| AUTH-03 | Agent | Ouvrir le lien de callback tenant-aware | Le slug employeur est conservé jusqu'à la destination finale | À exécuter |
| LMS-01 | Formateur A | Créer une formation et la rendre visible à A | Formation visible selon sa portée, pas dans B sans partage explicite | À exécuter |
| LMS-02 | Admin A | Inscrire un agent à une formation | Inscription et suivi liés à l'employeur A | À exécuter |
| LMS-03 | Agent A | Suivre une activité SCORM | Progression et achèvement correctement enregistrés | À exécuter |
| LMS-04 | Admin A | Consulter attestations et reporting | Données filtrées sur A, export cohérent | À exécuter |

## 3. Scénarios critiques à prioriser

1. **Isolation A/B** : tester les URL directes, les identifiants connus, les listes, les détails, les exports et les appels API. Ne pas se limiter à masquer les liens dans l'interface.
2. **Cycle de vie du compte agent** : inscription, confirmation, attente RH, approbation, connexion, suspension et réactivation.
3. **Invitation d'un compte existant** : conserver le compte Auth, l'historique, les identifiants et les affiliations existantes.
4. **Callbacks Auth** : tester les e-mails reçus, les liens réels, les erreurs, l'expiration et le maintien du contexte employeur.
5. **Parcours pédagogique** : inscription, lancement SCORM, suivi, achèvement, attestation et reporting.

## 4. Preuves à conserver

Pour chaque cas :
- identifiant du scénario et date de test ;
- profil utilisé (sans adresse personnelle ni secret dans les captures partagées) ;
- résultat attendu et résultat observé ;
- capture d'écran expurgée si utile ;
- statut : réussi, échec, bloqué ou non testé ;
- anomalie GitHub associée si nécessaire.

## 5. État actuel

- Tests automatisés PostgreSQL 17, RLS, rôles, inscription autonome et concurrence : validés sur la branche.
- Tests Deno et CORS : validés.
- Tests de routage tenant et sécurité des redirections après connexion : intégrés à la CI ; étape dédiée réussie dans le run 46618400200.
- Build Next.js et bundle Cloudflare : réussis (run 46618400149).
- Tests SQL d'inscription autonome : réussis (run 46618400135).
- Playwright public : les tests de la page de connexion ont réussi sur la preview Cloudflare (run 46618400308).
- La validation multi-employeurs (run 46618400200) a validé les tests de sécurité, migrations, branding et concurrence ; le build intégré est encore en cours de vérification.
- Aucun test d'authentification réelle, d'e-mail SMTP ou d'isolation navigateur A/B n'est déclaré réussi à ce stade.
- Aucun déploiement sur Supabase ou Cloudflare de production.

## 6. Critère de sortie

La recette est terminée uniquement lorsque tous les scénarios critiques ISO-01 à ISO-04, INS-01 à INS-04 et AUTH-01 à AUTH-03 sont exécutés et documentés, qu'aucune anomalie bloquante n'est ouverte, et que les tests LMS-01 à LMS-04 ont été validés. La réussite de la CI seule ne vaut pas validation fonctionnelle.
