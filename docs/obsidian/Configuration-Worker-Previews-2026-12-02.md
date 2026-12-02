# Configuration des Worker Previews Cloudflare — 2 décembre 2026

## Objectif

Basculer les previews Cloudflare vers un environnement isolé par branche/PR, relié au projet Supabase staging, sans toucher à la production.

## Diagnostic initial

- Worker : `lms-ifap`; dépôt : `marcursNC/lms-ifap`.
- Branche de production : `main`; builds des branches hors production activés.
- Ancienne commande de version/preview : `npx opennextjs-cloudflare upload`.
- Commande de build : `npx opennextjs-cloudflare build`.
- Commande de déploiement : `npx opennextjs-cloudflare deploy`.
- L'ancien modèle pouvait réutiliser les paramètres de production.
- Cloudflare avertit que le passage au nouveau modèle ne permet pas de revenir à l'ancien modèle de preview.

## Variables Preview vérifiées dans Cloudflare

Dans Paramètres → Variables et secrets → Base des aperçus, les deux variables sont présentes :

- `NEXT_PUBLIC_SUPABASE_URL` — URL du projet LMS-IFAP-STAGING (`fmlhyymjkswthzokotkm`).
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — clé publishable du projet staging.

Les valeurs ne sont pas reproduites ici. Aucune clé `secret` ou `service_role` ne doit être utilisée côté client ou stockée dans Git.

## Configuration GitHub

Fichier `wrangler.jsonc` modifié sur `integration/multi-employer-platform` :

- Commit configuration : `50bbb08f9164e1f47423a543a4982fcb2cade068`.
- Bloc `previews.vars` ajouté avec les deux variables staging.
- Les paramètres Worker top-level existants sont conservés.

Documentation Obsidian initiale ajoutée au commit `b881ec3bfd0ad196f0a01b6655e6559f654ab2ad`.

## Activation Cloudflare — état observé

Le 2 décembre 2026, TinyFish a ouvert le panneau de configuration Cloudflare et :

- vérifié que la commande de preview affichée est exactement `npx wrangler preview` ;
- vérifié que Base des aperçus est présente et que les variables sont configurées ;
- coché « I have configured my Preview settings » ;
- cliqué « Activer les aperçus ».

Cloudflare a alors affiché Base des aperçus comme active et la commande `npx wrangler preview`. Cependant, la page affichait encore un bandeau **« Modifications non enregistrées »** et un bouton **« Enregistrer »**. L'enregistrement final n'est donc pas confirmé. Ne pas considérer la bascule comme définitivement enregistrée avant vérification du bouton Enregistrer et de l'état après sauvegarde.

Les paramètres de build observés sont restés inchangés : `npx opennextjs-cloudflare build`, répertoire racine `/`. Aucune modification Production n'a été demandée ni réalisée.

## Compatibilité Wrangler

Cloudflare Worker Previews nécessite Wrangler **4.135.0 ou ultérieur**. Le `package.json` de la branche déclare `wrangler: latest`, mais cela ne prouve pas quelle version le build Cloudflare installe réellement. Vérifier la version résolue dans le build avant de conclure.

## État des travaux

- [x] Variables Preview staging vérifiées dans Cloudflare.
- [x] Bloc `previews.vars` ajouté à `wrangler.jsonc`.
- [x] Commande affichée dans le panneau : `npx wrangler preview`.
- [x] Activation initiée dans Cloudflare.
- [ ] Confirmer l'enregistrement final dans Cloudflare (une tentative TinyFish de vérification/enregistrement est restée bloquée en navigation ; aucun clic final sur « Enregistrer » n'est confirmé).
- [ ] Confirmer Wrangler >= 4.135.0 dans le build.
- [ ] Déclencher/attendre le build de preview de `integration/multi-employer-platform` et identifier l'URL réellement fournie par le nouveau modèle.
- [ ] Récupérer l'URL de preview générée.
- [ ] Mettre à jour le workflow Playwright si nécessaire pour cibler l'URL du nouveau modèle, puis relancer les tests.

## Dernier état CI observé (2 décembre 2026)

Sur le commit documentaire `0cd1ce9300a7fe2fb9491eed16bfb39fd3616078` :
- Validation multi-employeurs : succès.
- Build Next.js : succès.
- Tests SQL Supabase : succès.
- Smoke tests Edge Functions staging : succès.
- Playwright preview : échec ; les deux tests des routes `/espace/collectivite-demo/login` reçoivent HTTP 503, alors que les deux tests publics généraux passent. Les logs montrent que la preview testée est toujours `https://integration-multi-employer-platform-lms-ifap.marcdelareunion.workers.dev`. Ne pas assouplir les assertions : déterminer d'abord si cette URL correspond encore au nouveau mécanisme de preview et vérifier les bindings/variables injectés.
- [ ] Vérifier que la preview utilise exclusivement le projet Supabase staging.

## Prochaine procédure

1. Revenir à Cloudflare → Worker `lms-ifap` → Paramètres → Compilations.
2. Vérifier si « Modifications non enregistrées » est toujours affiché.
3. Si oui, vérifier une dernière fois la commande `npx wrangler preview` et cliquer « Enregistrer ».
4. Vérifier la version Wrangler utilisée dans le build Cloudflare.
5. Laisser le build de la branche se terminer, puis tester son URL et lancer Playwright.

## Références officielles

- https://developers.cloudflare.com/workers/previews/
- https://developers.cloudflare.com/workers/previews/get-started/
- https://developers.cloudflare.com/workers/previews/configuration/
- https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/

## Garde-fous

- Ne pas fusionner la PR #5 sans validation explicite.
- Ne pas déployer ni modifier la configuration Production.
- Ne jamais copier de données de production vers staging.
- Ne jamais stocker de clé `secret` ou `service_role` dans Git.
