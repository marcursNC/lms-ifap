# Inscription autonome multi-employeurs — architecture

**Statut :** conception validée, première migration préparée sur une branche de travail.  
**Périmètre :** LMS IFAP générale et portails personnalisés des employeurs.

## Décision fonctionnelle

Deux portes d'entrée utilisent un seul processus métier :

1. **LMS générale** : l'agent choisit son employeur dans la liste des organisations qui autorisent les inscriptions.
2. **Portail employeur** : l'employeur est identifié par son slug dans l'URL ; le formulaire présélectionne cet employeur et ne propose pas de changer d'organisation.

L'agent crée son identité avec Supabase Auth (adresse e-mail et mot de passe), confirme son adresse, puis demande son rattachement.

## Règles de sécurité

- Aucun rôle d'administration n'est attribué à l'inscription autonome.
- Le rôle attribué après validation est toujours `learner`.
- Le rattachement est soumis à validation par défaut. L'organisation pourra ensuite choisir l'approbation automatique.
- Un compte ne peut avoir qu'une période d'affiliation ouverte à la fois, conformément aux index et déclencheurs du lot 2.
- Un agent déjà rattaché à un employeur ne peut pas ouvrir un second rattachement par le formulaire ; le changement d'employeur suit le processus de transfert déjà prévu.
- Les écritures sur les demandes et les affiliations passent par des fonctions SQL contrôlées. Aucun client ne peut écrire directement dans `learners`, `agents` ou `organization_members`.
- Les demandes sont lisibles par leur auteur, l'administrateur de l'employeur concerné et l'administrateur IFAP. Les formateurs ne peuvent pas les approuver.

## Données

- `organizations.slug` identifie le portail.
- `organizations.registration_enabled` active ou ferme l'inscription autonome. La valeur par défaut est `false` : aucune organisation existante n'est publiée avant activation explicite.
- `organizations.registration_requires_approval` vaut `true` par défaut.
- `organization_registration_requests` conserve les demandes et leur état.
- `registration_organizations` expose uniquement l'identifiant, le nom et le slug des organisations ouvertes à l'inscription.

## Flux technique cible

1. Le formulaire appelle `supabase.auth.signUp` et place les champs de profil et l'identifiant d'organisation dans les métadonnées d'inscription. Ces métadonnées ne sont jamais utilisées comme preuve de rôle ou d'autorisation.
2. Le lien de confirmation revient sur `/auth/callback`.
3. Après échange du code PKCE, le callback récupère l'utilisateur authentifié et appelle `submit_organization_registration`.
4. La fonction vérifie l'utilisateur, l'adresse e-mail, l'ouverture des inscriptions et l'absence d'affiliation active.
5. Elle crée une demande en attente ou active le rattachement si l'organisation a explicitement choisi l'approbation automatique.
6. Un administrateur employeur traite les demandes avec `review_organization_registration`.
7. L'approbation crée la fiche `learners`, laisse le déclencheur existant gérer `agents`, puis crée la membership avec le rôle `learner`.

## Écrans à développer

- `/register` : formulaire général avec sélection d'employeur.
- `/employeur/[slug]/inscription` : formulaire préconfiguré pour un employeur.
- `/inscription-en-attente` : confirmation de la demande.
- `/inscriptions` : file de demandes pour les administrateurs autorisés.
- `/registration-settings` : ouverture/fermeture et choix du mode de validation par employeur.

## Déploiement et vérifications

La migration associée doit être rejouée sur une base de test jetable avant toute application en production. Vérifier notamment :
- inscription anonyme interdite au niveau RPC ;
- organisations fermées non proposées et refusées côté SQL ;
- impossible d'approuver depuis un autre employeur ;
- formateur non autorisé à approuver ;
- auto-approbation désactivée par défaut ;
- aucune double affiliation ouverte ;
- aucune possibilité de s'attribuer un rôle autre que `learner` ;
- le compte et l'historique restent cohérents après transfert.

**Important :** les écrans et tests automatisés sont présents et les contrôles CI sont verts. La migration ne doit pas être appliquée à la production avant la revue finale des privilèges/RLS, la configuration des URL de redirection Supabase Auth et la recette de bout en bout en préproduction.


## Validation automatisée

Un workflow GitHub Actions (`.github/workflows/supabase-sql-tests.yml`) exécute la suite SQL `inscription` sur un conteneur PostgreSQL jetable lors des pull requests touchant `supabase/**`. Cette validation ne nécessite pas de branche Supabase payante et n'utilise pas la base de production. Les tests SQL enrichis ont réussi sur PostgreSQL 16 jetable (GitHub Actions). Ils couvrent les slugs des nouveaux employeurs, les valeurs par défaut, la visibilité publique, l'absence de confirmation e-mail, les demandes concurrentes entre employeurs, les droits des administrateurs, le paramétrage employeur et les rattachements. Le build Next.js et la génération du bundle Cloudflare Workers via OpenNext ont également réussi (GitHub Actions).


## Revue de sécurité (état de production)

La revue Supabase a été lancée sur la base de production avant application de cette migration. Elle signale des avertissements préexistants : une fonction publique SECURITY DEFINER exécutable par anon (`verify_attestation`), 20 fonctions SECURITY DEFINER exécutables par authenticated et la protection contre les mots de passe compromis désactivée. Ces constats ne portent pas sur les trois nouvelles RPC, qui ne sont pas encore en production. Ils devront faire l'objet d'une revue séparée ; ne pas les corriger dans cette migration sans analyse de leurs usages.

La migration ajoute aussi un déclencheur qui attribue un slug aux organisations créées après son application. Les inscriptions restent désactivées par défaut.


Le paramétrage est désormais disponible dans l'interface administrateur via `/registration-settings`. La RPC `update_organization_registration_settings` limite la modification à l'administrateur de l'employeur concerné ou à l'administrateur IFAP.


## Gestion des agents et import RH

La page `/learners` devient l'annuaire de gestion des agents par employeur :
- recherche par nom, e-mail, matricule, fonction et service ;
- création et modification d'une fiche employeur ;
- activation/désactivation d'une fiche sans supprimer l'historique ;
- import CSV (séparateur virgule ou point-virgule), modèle téléchargeable, contrôle des doublons et rapport de lignes rejetées ;
- limite de 2 Mo et 1 000 lignes par import.

L'import crée des **fiches agents**, pas des comptes de connexion Supabase Auth. L'agent peut ensuite créer son compte depuis le formulaire d'inscription autonome. Après confirmation de son e-mail, la fonction d'activation réutilise sa fiche RH préexistante si l'adresse correspond exactement dans le même employeur. En cas de plusieurs fiches correspondantes ou d'une adresse déjà liée à un autre compte, l'opération est bloquée et nécessite une vérification administrative.

Les fiches désactivées ne sont pas supprimées. La désactivation suspend l'accès aux formations de cette affiliation, sans supprimer le compte de connexion ni l'historique. Le changement d'adresse e-mail est verrouillé depuis la fiche lorsque le compte est déjà lié : l'e-mail d'authentification doit être changé dans le parcours Auth.


### Cycle de vie des affiliations

- Suspension temporaire : `is_active = false`, sans clôturer la période.
- Fin d'affiliation : RPC `end_organization_affiliation`, réservée à l'administrateur de l'employeur ou à l'administrateur IFAP. La date est fixée au jour courant (Nouméa) par défaut et ne peut être antérieure au début ni future.
- La période terminée reste consultable dans l'historique pédagogique ; le compte de connexion n'est pas supprimé. Le rôle stagiaire est retiré de l'ancien employeur, puis attribué au nouvel employeur lors du prochain rattachement.
- Un agent peut ensuite rejoindre un autre employeur avec le même identifiant d'agent. Les tests vérifient la continuité de l'identité et l'absence d'agent provisoire orphelin.
