# Configuration des Worker Previews Cloudflare — 2 décembre 2026

## Objectif

Isoler les previews Cloudflare de la production et les relier à Supabase staging, sans toucher à la production.

## État des environnements

- Dépôt : `marcursNC/lms-ifap`.
- Branche de travail : `integration/multi-employer-platform`.
- PR #5 : ouverte, en brouillon, non fusionnée.
- Supabase staging : projet `fmlhyymjkswthzokotkm`.
- Worker : `lms-ifap`.
- Branche Cloudflare de production : `main`.

## État Cloudflare — incertain, risque de configuration

Les inspections de l'interface Cloudflare du 2 décembre ont donné des résultats contradictoires :

- Une première opération a activé le panneau Worker Previews et affiché `npx wrangler preview`, mais la page indiquait encore « Modifications non enregistrées ».
- Une inspection ultérieure a montré la commande de déploiement `npx opennextjs-cloudflare deploy`, sans commande Preview visible.
- Une autre inspection de la page Builds identifiée comme Production a montré les variables de build Supabase staging dans cette configuration.
- Il n'est donc pas démontré que les paramètres Preview sont enregistrés et isolés. La prochaine compilation de `main` pourrait potentiellement embarquer des paramètres staging.

**Décision de sécurité : aucun build/deploy Production ne doit être déclenché et aucune variable Production ne doit être modifiée avant clarification.**

## Configuration GitHub observée

Le fichier `wrangler.jsonc` de la branche contient un bloc `previews.vars` avec l'URL Supabase staging et une clé publishable staging. Ne jamais reproduire les valeurs de clé dans la documentation ou les messages. Cette configuration Wrangler ne prouve pas à elle seule que les variables sont présentes au moment du build Next.js Workers Builds.

Le `package.json` déclare actuellement `wrangler: latest`, `@opennextjs/cloudflare: latest`, `next: latest` et plusieurs dépendances Supabase en `latest`. Le workflow installe avec `pnpm install --no-frozen-lockfile`; aucun lockfile pnpm n'était présent dans le dépôt lors de l'inspection. Le dernier run CI a effectivement résolu Wrangler 4.170.0 et OpenNext 1.20.19, mais la dépendance `latest` et l'absence de lockfile rendent les builds non reproductibles. Wrangler 4.170.0 dépasse le minimum 4.135.0 requis par Worker Previews.

## Diagnostic Playwright — dernier run

Run GitHub Actions : [46818338301](https://github.com/marcursNC/lms-ifap/actions/runs/46818338301), déclenché par le commit documentaire de la branche.

- Validation multi-employeurs : succès.
- Build Next.js / Cloudflare : succès.
- Tests SQL Supabase : succès.
- Smoke tests Edge Functions staging : succès.
- Playwright : échec.

Le workflow attend une réponse HTTP 200 sur `/login` de l'URL historique `https://integration-multi-employer-platform-lms-ifap.marcdelareunion.workers.dev`. Cette URL répond bien 200 sur la page de connexion générale. Les deux tests du portail `/espace/collectivite-demo/login` reçoivent systématiquement HTTP 503. Les deux tests publics généraux passent.

Le middleware retourne explicitement ce 503 lorsque la lecture Supabase de `organization_sites` échoue. Le code de la branche utilise `process.env.NEXT_PUBLIC_SUPABASE_URL` et `process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dans le middleware, puis interroge `organization_sites`. Le test navigateur confirme que le message 503 est renvoyé en HTML côté serveur ; aucune requête navigateur directe vers Supabase n'est attendue.

Contrôles déjà effectués sur staging :
- le slug `collectivite-demo` existe et est actif ;
- une requête SQL sous rôle `anon` peut lire cette ligne ;
- la policy RLS SELECT autorise la lecture des espaces actifs ;
- la clé publishable de la configuration de branche correspond à une clé publishable du projet staging.

Ces contrôles ne prouvent pas que le Worker preview reçoit les bonnes variables pendant le build et à l'exécution. La cause précise du 503 reste donc à établir. Il ne faut ni affaiblir les tests ni modifier les policies RLS sans preuve.

## Diagnostic runtime en cours

Une inspection Cloudflare en lecture seule a été lancée via le profil connecté pour trouver les erreurs runtime dans Observability/Logs correspondant aux requêtes tenant. L'automatisation est encore en cours et n'a pas fourni de résultat terminal au moment de cette mise à jour. Aucun réglage n'a été modifié.

Si les logs Cloudflare ne sont pas accessibles, prochaine action technique sur la branche uniquement : ajouter une journalisation serveur minimale et non sensible du code HTTP/code d'erreur Supabase lors de l'échec de lecture `organization_sites`, sans journaliser les clés, cookies, tokens, e-mails ou payloads ; reconstruire la preview et relire les logs. Cette instrumentation devra rester temporaire ou être conservée uniquement si elle apporte une observabilité sécurisée.

## Actions restantes

1. Confirmer et enregistrer la configuration Worker Previews dans le bon onglet Cloudflare.
2. Vérifier séparément variables de build et variables runtime Preview.
3. Vérifier que les variables Production restent liées au projet Supabase Production.
4. Obtenir l'URL officielle de la preview Cloudflare de la branche ; ne pas présumer que l'ancienne URL historique est encore l'URL Preview correcte.
5. Faire pointer Playwright vers cette URL officielle.
6. Résoudre le 503 par les logs runtime et la configuration effective des bindings, sans contourner le contrôle tenant.
7. Rendre les dépendances reproductibles : versions exactes et lockfile pnpm, après vérification des versions compatibles.
8. Relancer les workflows et conserver les assertions strictes.

## Garde-fous

- Ne pas fusionner la PR #5 sans autorisation explicite.
- Ne pas déployer ni modifier la production.
- Ne pas copier de données de production vers staging.
- Ne jamais stocker une clé `secret` ou `service_role` dans Git.
- Ne jamais publier les valeurs de clés publishable dans la documentation.
- Les tests SQL avec rollback ne doivent laisser aucune donnée de test persistante.

## Références techniques

- https://developers.cloudflare.com/workers/previews/
- https://developers.cloudflare.com/workers/previews/get-started/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- https://opennext.js.org/cloudflare/howtos/env-vars
