# Site d'Operia

Vitrine, tarifs et documentation d'Operia, en français et en anglais, avec Astro. Le site est entièrement statique : ni serveur, ni service externe, ni traceur. Les polices sont servies par le site lui-même.

Ce dossier est un projet pnpm à part : l'installer ne touche pas à l'application.

```bash
cd site
pnpm install
pnpm dev       # http://localhost:4321
pnpm check     # types
pnpm build     # site final dans dist/
pnpm preview   # sert dist/
```

## Mise en ligne

Chaque envoi sur `main` met le site en ligne sur GitHub Pages (`.github/workflows/pages.yml`), avec la bonne adresse, que le dépôt ait un domaine personnel ou non.

Pour un autre hébergement statique, donnez l'adresse au moment de construire, puis déposez `dist/`. `SITE_URL` active les adresses canoniques et l'image de partage ; `SITE_BASE` ne sert que si le site n'est pas à la racine du domaine.

```bash
SITE_URL=https://exemple.fr pnpm build
SITE_URL=https://exemple.fr SITE_BASE=/operia pnpm build
```

Avant d'ouvrir le site au public, le paquet `operia` doit être sur npm : l'accueil et le guide d'installation proposent `npx operia start`.

## D'où vient le contenu

| Contenu | Source |
|---|---|
| Guides | `packages/operia/catalog/docs/fr/` et `docs/en/`, les mêmes que dans l'application |
| Agents, compétences | `packages/operia/catalog/agents/` et `skills/` (anglais), `locales/fr/` (français) |
| Missions, routines, règles | `workflows.json`, `routines.json` et `hooks.json` du catalogue |
| Installation, ligne de commande, données | `src/content/docs/fr/` et `en/` |
| Offres et prix | `src/lib/offres.ts` |
| Ordre et titres du menu | `src/lib/docs.ts` |
| Textes de l'accueil | `src/components/home/`, un fichier par section |

Modifier un guide dans l'application met donc le site à jour à la construction suivante.

## Français et anglais

Le français est à la racine (`/`, `/tarifs/`, `/docs/`), l'anglais sous `/en/` (`/en/pricing/`, `/en/docs/`). Une même page sert les deux langues : chaque composant contient ses textes côte à côte, dans un appel `pick(lang, { fr, en })`. `pnpm check` signale un texte oublié dans l'une des deux.

- `src/i18n/index.ts` : langues, adresses de l'accueil, des tarifs et de la documentation.
- `src/lib/docs.ts` : titres et adresses de chaque page de documentation, dans les deux langues.
- La recherche a un index par langue (`/search.json` et `/en/search.json`).

## Offres et prix

Tout est dans `src/lib/offres.ts` : prix (hors taxes, la mention est ajoutée partout), nombre de business et d'utilisateurs, contenu de chaque offre. L'accueil, la page des tarifs, le tableau comparatif et la recherche en dépendent.

Tant que le champ `buy` d'une offre payante est vide, le site indique « Abonnement pas encore en vente » et propose d'essayer Operia. Y mettre l'adresse de paiement fait apparaître le bouton « Choisir ».

## Les cordes

Douze faisceaux de lignes, l'orchestrateur et ses onze agents, traversent la page d'accueil et changent de forme à chaque section.

- `src/scripts/cordes/scenes.ts` : une fonction par section, choisie avec `data-scene`. Les formes s'accrochent aux éléments de la page (`data-focus`, `data-rail`, `data-gate`…).
- `src/scripts/cordes/index.ts` : défilement, vibration sous la souris ou le doigt, passage d'une forme à l'autre.
- `src/scripts/cordes/gl.ts` : dessin en WebGL2, un seul appel par image.

Sans WebGL2, sans JavaScript ou avec les animations réduites, chaque section garde une version fixe et complète.

## Couleurs

Les jetons sont dans `src/styles/tokens.css`. La couleur chaude (`--you`) est réservée à ce que l'utilisateur décide : valider, démarrer. Ne l'employez pas pour décorer.

## Captures d'écran

`src/assets/captures/` contient l'interface réelle, avec le business de démonstration fourni par Operia (« Atelier Levain » en français, « Risewell Bakery » en anglais, tous deux fictifs), dans un dossier par langue.
