# Configuration des Worker Previews Cloudflare — 2 décembre 2026

## Objectif

Remplacer l'ancien modèle de preview Cloudflare (qui pouvait réutiliser les paramètres de production) par les **Worker Previews** isolées par branche et pull request, pour tester la branche `integration/multi-employer-platform` sans toucher à la production.

## Diagnostic confirmé

- Worker Cloudflare concerné : `lms-ifap`.
- Dépôt Workers Builds connecté : `marcursNC/lms-ifap`.
- Branche de production : `main`.
- Builds des branches hors production : activés.
- Ancien modèle de preview encore actif au début de l'intervention.
- Commande de build : `npx opennextjs-cloudflare build`.
- Commande de déploiement : `npx opennextjs-cloudflare deploy`.
- Ancienne commande de version/preview : `npx opennextjs-cloudflare upload`.
- La fenêtre Cloudflare précise que le passage aux Worker Previews est irréversible depuis l'interface et remplace la commande de preview par `npx wrangler preview`.

## Variables Preview

Le profil Cloudflare a été vérifié dans **Paramètres → Variables et secrets → Base des aperçus**. Les deux variables sont présentes :

- `NEXT_PUBLIC_SUPABASE_URL` — projet LMS-IFAP-STAGING (`fmlhyymjkswthzokotkm`).
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — clé publishable du même projet.

Aucune valeur de clé n'est reproduite dans cette documentation. La clé publishable est destinée à être utilisée côté client ; ne jamais y substituer une clé `secret` ou `service_role`.

## Modification GitHub

Fichier modifié sur la branche `integration/multi-employer-platform` :

- `wrangler.jsonc`
- Commit : `50bbb08f9164e1f47423a543a4982fcb2cade068`

Ajout d'un bloc `previews.vars` contenant l'URL staging et la clé publishable staging. Le bloc `previews` permet à Wrangler de construire une configuration de preview explicite et versionnée.

Le fichier conserve les paramètres top-level existants : nom du Worker, entrée OpenNext, date/flags de compatibilité, observabilité et assets.

## Compatibilité Wrangler

La documentation Cloudflare indique que Worker Previews nécessite Wrangler **4.135.0 ou ultérieur**. Le dépôt déclare actuellement `wrangler: latest` dans les dépendances de développement et installe avec pnpm dans le workflow de preview. Vérifier la version effectivement installée dans le build Cloudflare après activation ; si elle est inférieure à 4.135.0, épingler une version compatible.

## État au 2 décembre 2026

- [x] Variables Preview staging présentes dans Cloudflare Base des aperçus.
- [x] Configuration `previews.vars` ajoutée à `wrangler.jsonc` sur la branche de développement.
- [x] Aucun changement de configuration Production.
- [x] Aucun déploiement de production.
- [x] PR #5 non fusionnée.
- [ ] Activation du nouveau modèle Worker Previews dans Cloudflare.
- [ ] Confirmer que Cloudflare utilise `npx wrangler preview`.
- [ ] Confirmer la version Wrangler >= 4.135.0.
- [ ] Déclencher un build de preview de la branche et récupérer son URL.
- [ ] Relancer Playwright sur les portails employeurs.
- [ ] Vérifier l'accès au projet Supabase staging et l'absence d'accès aux données production.

## Procédure de reprise

1. Dans Cloudflare → Worker `lms-ifap` → Paramètres → Compilations, ouvrir la fenêtre « Activer les aperçus Worker ».
2. Vérifier que les variables Preview ont été configurées et que le bloc `previews.vars` est présent dans `wrangler.jsonc`.
3. Confirmer le champ de commande d'aperçu `npx wrangler preview`.
4. Cocher « I have configured my Preview settings » puis activer les aperçus uniquement après revue finale.
5. Attendre le build de la branche `integration/multi-employer-platform`.
6. Tester l'URL de preview et exécuter les tests Playwright.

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
