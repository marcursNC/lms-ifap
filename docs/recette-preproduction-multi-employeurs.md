# Recette de préproduction — LMS multi-employeurs

**Statut :** à exécuter — aucun test navigateur réel n'est déclaré réussi à ce stade.  
**Branche :** `integration/multi-employer-platform`  
**PR :** [#5](https://github.com/marcursNC/lms-ifap/pull/5)  
**Règle absolue :** ne pas utiliser la base, les comptes, les adresses e-mail ou les données de production pour cette recette.

## 1. Pré-requis d'environnement

- [ ] Disposer d'un environnement de préproduction isolé de la production (base Supabase dédiée ou environnement de test contrôlé).
- [ ] Vérifier le statut du projet Supabase de test et relever son identifiant.
- [ ] Appliquer les migrations de la branche dans l'ordre, après sauvegarde et vérification de l'historique de migration de cet environnement.
- [ ] Déployer les trois Edge Functions de la branche : `invite-initial-org-admin`, `manage-organization-member`, `list-organization-members`.
- [ ] Configurer les secrets serveur requis, sans jamais exposer la clé service-role au navigateur.
- [ ] Configurer le SMTP de test et les modèles d'e-mail.
- [ ] Autoriser les URL de callback exactes de préproduction dans Supabase Auth.
- [ ] Configurer `LMS_PUBLIC_URL` sur l'URL de préproduction.
- [ ] Déployer le bundle Cloudflare de la branche sur une cible de préproduction, sans remplacer le site public.
- [ ] Vérifier les journaux Supabase, Cloudflare et les erreurs navigateur.

**Blocage actuel constaté le 1er décembre 2026 :** le projet Supabase LMS-IFAP actif est la production ; il n'existe pas de projet de préproduction actif identifié dans l'accès connecté. La production ne contient pas les migrations de ce lot et ne déclare aucune Edge Function. Ne pas y déployer pour contourner cette absence.

## 2. Comptes et organisations de test

Créer des identités de test distinctes, avec des adresses e-mail contrôlées :

| Identité | Rôle | Périmètre |
|---|---|---|
| IFAP-Test | `platform_admin` | Administration centrale |
| Employeur-A-Admin | `org_admin` | Employeur A |
| Employeur-A-Formateur | `trainer` | Employeur A |
| Employeur-A-Agent | `learner` | Employeur A |
| Employeur-B-Admin | `org_admin` | Employeur B |
| Agent-Sans-Affiliation | Auth confirmé, sans rôle employeur | Aucun employeur |

Utiliser deux employeurs fictifs, par exemple `collectivite-test-a` et `collectivite-test-b`. N'utiliser aucun agent réel ni aucune donnée personnelle réelle.

## 3. Matrice de recette fonctionnelle

### A. Portails et identité visuelle

- [ ] L'URL `/espace/collectivite-test-a` affiche le nom, le logo, le texte d'accueil et les couleurs de A.
- [ ] L'URL de B affiche une identité visuelle indépendante.
- [ ] Une modification du branding de A ne modifie jamais B.
- [ ] Un administrateur A ne peut pas modifier le branding de B.
- [ ] Un formateur ou un apprenant ne peut pas modifier le branding.
- [ ] Un portail suspendu n'est plus accessible publiquement.
- [ ] Les liens internes conservent le préfixe `/espace/<slug>`, y compris après navigation et redirection.
- [ ] Les pages de connexion, inscription et callback fonctionnent avant rattachement.

### B. Gestion des membres et invitations

- [ ] IFAP crée un employeur de test et désigne son premier administrateur.
- [ ] L'administrateur A invite un nouvel utilisateur.
- [ ] Le destinataire reçoit l'e-mail, suit le lien et arrive sur le portail A.
- [ ] L'administrateur A rattache un compte Auth existant.
- [ ] Les rôles `org_admin`, `trainer` et `learner` sont correctement attribués.
- [ ] L'administrateur A suspend puis réactive un membre ; l'effet reste limité à A.
- [ ] La suspension dans A ne désactive pas le compte Auth global ni l'affiliation dans B.
- [ ] L'administrateur A ne peut pas attribuer `platform_admin`.
- [ ] Un administrateur ne peut pas suspendre, rétrograder ou supprimer le dernier administrateur actif de son périmètre.
- [ ] Les listes de membres ne révèlent aucun e-mail ni profil d'un autre employeur.
- [ ] Un utilisateur non autorisé ne peut pas appeler directement les Edge Functions pour contourner l'interface.

### C. Inscription autonome et rattachement RH

- [ ] Les inscriptions sont fermées par défaut pour un nouvel employeur.
- [ ] Un employeur fermé n'apparaît pas dans la liste publique.
- [ ] L'inscription générale permet de choisir un employeur ouvert.
- [ ] Le formulaire du portail A présélectionne A et ne permet pas de choisir B.
- [ ] Un e-mail non confirmé ne peut pas créer de demande active.
- [ ] Après confirmation, la demande apparaît dans la file de A.
- [ ] Seuls les administrateurs A et IFAP peuvent traiter cette demande.
- [ ] Un formateur A, un administrateur B et un utilisateur anonyme ne peuvent pas l'approuver.
- [ ] L'approbation attribue uniquement le rôle `learner`.
- [ ] Un agent RH préimporté est relié à sa fiche existante sans doublon.
- [ ] Une adresse ambiguë ou déjà liée à un autre compte est refusée avec un message exploitable.
- [ ] Une seconde affiliation active ou ambiguë est refusée.
- [ ] Le transfert d'employeur conserve le même `agent_id` et l'historique pédagogique.
- [ ] L'approbation automatique reste désactivée tant qu'un administrateur ne l'a pas explicitement activée.

### D. Parcours pédagogiques et non-régression

- [ ] Un apprenant A accède uniquement à ses formations et inscriptions autorisées.
- [ ] Un formateur A ne voit pas les apprenants et sessions de B.
- [ ] Le catalogue, les sessions, les évaluations et les attestations restent accessibles dans le bon contexte tenant.
- [ ] Le lancement et le suivi d'un module SCORM fonctionnent.
- [ ] Les liens profonds, retours de connexion et redirections conservent le bon portail.
- [ ] La vérification publique d'une attestation reste fonctionnelle.
- [ ] Les pages principales sont utilisables sur mobile.

## 4. Contrôles techniques et sécurité

- [ ] Rejouer les tests SQL sur PostgreSQL 17.
- [ ] Vérifier les politiques RLS sur chaque table multi-employeurs.
- [ ] Vérifier les règles Storage : un administrateur A ne peut ni lire ni modifier les fichiers de branding de B.
- [ ] Vérifier qu'aucune clé service-role ou secret n'apparaît dans le bundle navigateur, les sources publiques ou les journaux client.
- [ ] Vérifier les fonctions `SECURITY DEFINER` nouvellement introduites : propriétaire, `search_path`, contrôle `auth.uid()`, droits EXECUTE et exposition API.
- [ ] Exécuter les Security Advisors Supabase après migrations et déploiement des fonctions.
- [ ] Distinguer les avertissements préexistants de production des alertes réellement introduites par ce lot.
- [ ] Vérifier les journaux d'invitation, les erreurs SMTP, les expirations de liens et les redirections.
- [ ] Vérifier qu'une invitation ou un rattachement interrompu ne laisse pas de compte ou d'affiliation orphelins.

## 5. Critères de sortie

La recette est acceptée uniquement si :

1. Tous les tests critiques d'isolation inter-employeurs sont réussis.
2. Les invitations et confirmations d'e-mail fonctionnent réellement.
3. Les six profils de test passent les parcours qui leur sont autorisés et se voient refuser les parcours interdits.
4. Les parcours agent, formateur, administrateur employeur et IFAP sont validés.
5. Les tests SCORM, attestations et navigation tenant-aware ne présentent pas de régression.
6. Les Security Advisors ont été examinés et les risques bloquants traités ou explicitement acceptés.
7. Les résultats, captures non sensibles, anomalies et décisions sont consignés dans GitHub et Obsidian.

## 6. Décision de mise en production

Après recette seulement :

- revue finale de la PR #5 ;
- décision explicite de fusion ;
- plan de déploiement ordonné : migrations, Edge Functions, secrets/Auth/SMTP, bundle Cloudflare ;
- vérification post-déploiement ;
- activation progressive des employeurs ;
- plan de retour arrière documenté.

**Aucune étape de cette section n'est réputée autorisée par la seule validation des tests automatisés.**
