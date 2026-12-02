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


## Diagnostic complémentaire — 2 décembre 2026 (inspection Cloudflare)

### Résultat de l'inspection du panneau Builds

Une inspection en lecture seule du Worker `lms-ifap` a rapporté :

- Build command : `npx opennextjs-cloudflare build`.
- Deploy command affichée : `npx opennextjs-cloudflare deploy`.
- Branche de production : `main`.
- Preview command : non configurée / non visible dans le panneau inspecté.
- L'état « Worker Previews activé » n'a pas pu être confirmé.
- Les variables de build visibles dans la section Compilations sont les deux variables Supabase, et leurs valeurs pointent vers le projet STAGING (`fmlhyymjkswthzokotkm`).
- L'inspection qualifiait cette page de configuration Production. Il faut donc traiter cette situation comme un risque potentiel pour la prochaine compilation de `main`, et non comme une preuve que les paramètres sont isolés à Preview.
- Ne pas lancer de build/deploy de production tant que la séparation n'est pas confirmée.

Attention : les variables de build Workers Builds et les variables runtime du Worker sont deux configurations distinctes. OpenNext indique que les variables `NEXT_PUBLIC_*` doivent être disponibles pendant le build pour être intégrées au bundle Next.js, et que les variables runtime doivent aussi être configurées dans le Worker. Référence : https://opennext.js.org/cloudflare/howtos/env-vars

### Diagnostic du portail employeur

Le test navigateur en lecture seule sur `/espace/collectivite-demo/login` a confirmé :

- réponse HTML statique avec le message « Impossible de vérifier cet espace pour le moment. » ;
- aucun script JavaScript chargé ;
- aucun appel réseau navigateur vers Supabase.

Le middleware est donc le point de sortie HTTP observé. La requête Supabase est exécutée côté serveur/Worker et n'apparaît pas dans le réseau du navigateur.

Vérifications staging réalisées :
- le site `collectivite-demo` existe et est actif ;
- une requête SQL sous rôle `anon` lit bien ce site ;
- la policy publique SELECT de `organization_sites` autorise les lignes actives ;
- la clé publishable référencée par `wrangler.jsonc` correspond à une clé du projet staging.

Ces éléments ne prouvent pas que le Worker exécutant la preview reçoit effectivement ces valeurs à l'exécution.

### Hypothèse prioritaire

L'application utilise dans `middleware.js` :

```js
process.env.NEXT_PUBLIC_SUPABASE_URL
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
```

OpenNext précise que les variables `NEXT_PUBLIC_*` doivent être disponibles pendant le build Workers Builds pour être intégrées au bundle Next.js, et que les variables runtime doivent être configurées côté Worker. Il faut vérifier séparément :
1. variables de build pour le build Preview ;
2. variables runtime de la Preview ;
3. variables de build et runtime Production, qui doivent pointer exclusivement vers la configuration Production.

Documentation :
- https://opennext.js.org/cloudflare/howtos/env-vars
- https://developers.cloudflare.com/workers/previews/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/

### Actions à effectuer avant tout nouveau test

- [ ] Vérifier dans Cloudflare que le panneau consulté correspond bien à la configuration Production et identifier où les variables de build Preview peuvent être isolées.
- [ ] Protéger la configuration Production : ses variables de build/runtime doivent pointer vers Supabase Production, jamais staging.
- [ ] Confirmer le basculement Worker Previews et la commande Preview exacte `npx wrangler preview`.
- [ ] Vérifier la version Wrangler réellement résolue ; Worker Previews exige Wrangler >= 4.135.0.
- [ ] Vérifier les variables de build et runtime propres à Preview, puis obtenir l'URL officielle Preview générée.
- [ ] Mettre à jour Playwright pour utiliser cette URL, et relancer les tests sans affaiblir les assertions.

### Garde-fous renforcés

- Ne pas lancer de déploiement Production tant que la configuration build observée pointe vers staging.
- Ne pas modifier les paramètres Production sans validation explicite.
- Ne pas supposer que les variables visibles dans un onglet Preview sont celles utilisées par le build ou le runtime.
- Ne pas fusionner la PR #5.
