# Operia — Business Operating System

[English](README.md) · **Français**

Plateforme locale de pilotage d'entreprise fondée sur une architecture multi-agents : un orchestrateur, des agents spécialisés par département, des skills réutilisables, une mémoire métier, des hooks déterministes, des connecteurs MCP et une gouvernance par validation humaine.

La vision d'origine est dans [SPEC.md](SPEC.md). La présentation destinée aux utilisateurs est dans [packages/operia/ReadmeFR.md](packages/operia/ReadmeFR.md).

## Démarrer

Prérequis : Node.js ≥ 22.16 et pnpm.

```bash
pnpm install
```

```bash
pnpm dev
```

L'interface est servie sur http://localhost:4747. Sans clé API, l'application tourne en **mode simulation** : le circuit complet est jouable, avec des textes préparés d'après l'activité décrite et un marché qui réagit quand on fait avancer le temps.

Version de production, telle que la lance `npx operia start` :

```bash
pnpm build
```

```bash
pnpm start
```

## Organisation du dépôt

```
packages/
  operia/                  Application (paquet npm « operia »)
    bin/operia.mjs         CLI : start, init, mcp
    app/                   Interface Nuxt (SPA) : 16 écrans
    server/
      api/                 Point d'entrée de l'API et flux d'événements (SSE)
      routes/mcp.ts        Operia exposé comme serveur MCP
      core/                Le cœur, sans dépendance à l'interface
        orchestrator.ts    Conversation, plans de mission, exécution, contrôle qualité
        runtime.ts         Boucle agent ↔ outils, journal d'exécution
        gateway/           Passerelle LLM : Claude, compatible OpenAI, simulation, routage, coûts, tarifs et comparatif
        memory.ts          Documents Markdown, entités, relations, recherche, complétude
        db.ts              Client Prisma, migrations appliquées au démarrage
        database.ts        Choix de la base (SQLite, PostgreSQL, MySQL / MariaDB), connexion, migrations, copie
        transfer.ts        Changement de base depuis l'interface : test, copie, bascule
        updates.ts         Mises à jour : dernière version publiée, installation, redémarrage, nouveautés
        sqlite-adapter.ts  Adaptateur Prisma pour le SQLite intégré à Node
        simulation/        Simulation d'un business : profil, textes (fr, en, ar), prospects, temps qui avance, démonstration
        guide.ts           Prochaine étape utile, calculée d'après l'état du business
        governance.ts      Niveaux d'autorisation et validations
        tools.ts           Outils internes des agents
        hooks.ts           Événement → action, planificateur
        advisor.ts         Conseils déterministes et revue stratégique
        discovery.ts       Lecture des sources, import .claude, extraction
        onboarding.ts      Parcours d'initialisation, templates
        agents.ts          Registre, versions, retour arrière, statistiques
        search.ts          Index d'extraits et recherche hybride (vecteurs + mots-clés)
        embeddings.ts      Embeddings : fournisseurs compatibles OpenAI, Voyage AI, repli local
        mcp/               Client MCP (connecteurs) et serveur MCP
        api/               Routes REST par domaine
    catalog/               Contenu embarqué, modifiable sans toucher au code
      agents/*.md          Fiches d'agents (frontmatter + instructions)
      skills/*/SKILL.md    Skills
      templates/*.json     Templates métier
      workflows.json       Plans de mission types
      hooks.json           Hooks par défaut
      connectors.json      Catalogue de connecteurs
      providers.json       Fournisseurs LLM, modèles, tarifs
      docs/<langue>/*.md   Guides de la documentation intégrée (en, fr, ar)
      locales/<langue>/    Traductions des agents et skills (titre, rôle, description…)
    prisma/                Schéma et migrations SQL
    scripts/               Outils de build et de migration
  create-operia/           `npx create-operia` : crée un workspace
site/                      Site de présentation et documentation (Astro), voir site/README.md
scripts/                   Préparation d'une version et essai du paquet npm
```

## Étendre

- **Un agent** : ajoutez `catalog/agents/<nom>.md` (frontmatter : `name`, `title`, `department`, `tier`, `skills`, `tools`, `permission`, `criteria`), ou créez-le dans *Équipe d'agents*.
- **Un skill** : ajoutez `catalog/skills/<nom>/SKILL.md`. Le format est celui des skills Claude Code.
- **Un template métier** : ajoutez `catalog/templates/<id>.json` (agents, skills, indicateurs, workflows, mots-clés de suggestion).
- **Un workflow** : ajoutez une entrée à `catalog/workflows.json` (étapes, agent et skill par étape, paramètres `{{nom}}`).
- **Un fournisseur LLM compatible OpenAI** : ajoutez une entrée à `catalog/providers.json`.

## Traductions

- **Interface** : `app/i18n/<langue>/*.ts` (anglais = référence). **Messages du serveur** : `server/core/i18n/<langue>.ts`.
- **Catalogue** : la version anglaise fait foi (`catalog/agents`, `catalog/skills`). Les traductions vivent dans `catalog/locales/<langue>/agents/<nom>.md` et `catalog/locales/<langue>/skills/<nom>.md` : leur frontmatter remplace titre, rôle, description et critères ; un corps non vide remplace les instructions. Dans les fichiers JSON, un texte traduit s'écrit `{ "en": "…", "fr": "…", "ar": "…" }`.
- Les prompts envoyés aux modèles restent en anglais ; la langue des livrables est imposée par la langue de travail du business.
- `pnpm --filter operia i18n:check` vérifie que chaque clé utilisée existe dans les trois langues, avec les mêmes paramètres.

## Base de données

Après une modification de `prisma/schema.prisma` :

```bash
pnpm --filter operia db:migration nom_de_la_migration
```

La migration SQL est écrite pour chaque base — `prisma/migrations/` (SQLite), `prisma/migrations-postgresql/` et `prisma/migrations-mysql/` — et appliquée au prochain démarrage. Pour PostgreSQL et MySQL, la différence est calculée sans serveur, par rapport à la copie du schéma enregistrée à la migration précédente (`prisma/snapshot.prisma`). Une migration écrite à la main (reprise de données) doit être déclinée pour chaque base.

Le moteur est le SQLite intégré à Node (`node:sqlite`), relié à Prisma par un petit adaptateur maison (`server/core/sqlite-adapter.ts`). Ce choix est délibéré : le paquet publié n'a **aucune dépendance**, donc ni binaire à télécharger ni script d'installation — condition pour que `npx operia` fonctionne partout. Les pilotes natifs essayés ont été écartés pour cette raison (`better-sqlite3` exige un script d'installation, `libsql` ne supporte pas le rechargement à chaud du serveur de développement).

PostgreSQL et MySQL / MariaDB passent par les adaptateurs officiels de Prisma (`@prisma/adapter-pg`, `@prisma/adapter-mariadb`), écrits en JavaScript pur et embarqués dans le build. `pnpm generate` produit un client par base à partir du même schéma (`scripts/prisma-variants.mjs` : `LONGTEXT` pour les textes longs sous MySQL) ; le code applicatif ne voit qu'un type de client. Pour tester sur un vrai serveur : `BASE=… TARGET_URL=postgresql://… node tests/database.mjs` (copie, bascule et retour), ou lancer les suites avec `OPERIA_DATABASE_URL`.

## Vérifier

```bash
pnpm check              # types et traductions
pnpm build && pnpm test # scénarios de bout en bout sur le serveur construit
```

`pnpm test` (`packages/operia/tests/run.mjs`) démarre le serveur construit dans un workspace temporaire, avec un faux fournisseur et un faux registre npm, lance les scénarios puis nettoie : rien ne touche à vos données ni à vos clés (les variables `*_API_KEY` sont écartées). Variantes : `node packages/operia/tests/run.mjs e2e extras` (suites choisies), `--db postgresql://…` (base vide sur un serveur), `e2e database --target mysql://…` (copie SQLite → autre base, bascule et retour), `--keep` (garde le workspace).

L'intégration continue (`.github/workflows/ci.yml`) lance la même chose à chaque push sur `main` et à chaque pull request : types et traductions ; scénarios sous Ubuntu (Node 22.16 et 24) et Windows ; scénarios et transfert de données sur PostgreSQL, MariaDB et MySQL.

Pour lancer une instance de test à côté du serveur de développement, sans toucher à vos données : `OPERIA_HOME=<dossier de test> OPERIA_BUILD_DIR=<dossier de build> NUXT_IGNORE_LOCK=1 pnpm --filter operia exec nuxt dev --port 4810`. L'adresse de l'équipe et celle des clients ne répondent qu'avec la version construite : en développement, Vite refuse tout autre nom que `localhost`.

Les scénarios peuvent aussi se lancer un par un depuis `packages/operia`, contre un serveur de test déjà démarré (`BASE=http://127.0.0.1:4810/api OPERIA_TEST_HOME=<workspace de ce serveur> node tests/e2e.mjs`). Ils tournent en mode simulation : aucun appel externe, aucun coût. Ils créent des business de test.

| Script | Ce qu'il couvre |
|---|---|
| `node tests/access.mjs` | Accès local : refus sans session ni jeton, lien d’ouverture à usage unique, jeton MCP sans droit de valider, autres sites et adresses, déconnexion, `operia open` et `operia mcp` |
| `node tests/reviews.mjs` | Relecture par le client : liens et codes, ce que le client voit et ne voit pas, réponses et nouvelles versions, adresse qui n'ouvre que cette page, lien retiré ou expiré |
| `node tests/team.mjs` | Mode équipe : activation, invitations, chaque route refusée aux rôles trop restreints, isolement entre clients, journal nominatif, jetons personnels, adresse HTTPS, retour au solo |
| `node tests/two-factor.mjs` | Double authentification : activation, connexion en deux étapes, code à usage unique, codes de secours, essais limités, lien de mot de passe, exigence pour toute l'équipe, téléphone perdu |
| `node tests/e2e.mjs` | Création d'un business, lecture d'un dossier, extraction, questions, activation, conversation, plan, mission à 4 agents, validation d'une publication, conseils, journal |
| `node tests/extras.mjs` | Workflows, révision d'un agent avec version et retour arrière, tâche du plan d'action, règle personnalisée (hook), graphe, client MCP, suppression, langues (contenu installé en français et en arabe, langue de l’interface, messages du serveur), index et recherche dans la mémoire |
| `node tests/fake-llm.mjs` puis `node tests/feedback.mjs` | Boucle de retour : résultats partiels et contacts générés, correction demandée et nouvelles versions, retour en attente si l’agent échoue, agents de prospection proposés d’après l’objectif |
| `node tests/simulation.mjs` | Simulation d'un business : objectifs de l'utilisateur, mission, validations, temps qui avance, tendances, guide, suppression des données simulées, démonstration en trois langues, compteurs du menu, titres de l'historique |
| `node tests/fake-llm.mjs` puis `node tests/clients.mjs` | Suivi d’un client : budget mensuel (alerte, arrêt, mission en pause puis reprise, modèles sans tarif), rapport d’activité (sections, textes échappés et conservés, marque de l’agence, export PDF avec Edge ou Chrome) |
| `node tests/fake-llm.mjs` puis `node tests/routines.mjs` | Routines : occurrences, enchaînement complet, pause, arrêt, rattrapage unique, routine globale ou sur une sélection, demande en langage naturel, suppression |
| `node tests/migration.mjs` | Mise à jour d’une base remplie, sans serveur : aucune donnée perdue, table recréée, migration en échec annulée |
| `node tests/updates.mjs` | Mises à jour : faux registre npm, nouvelle version, Node trop ancien, version dépréciée, registre indisponible, installation d'un faux paquet dans un workspace |
| `node tests/database.mjs` | Changement de base : erreurs de connexion, copie SQLite → base cible, bascule, écriture, retour à SQLite |
| `node tests/fake-llm.mjs` puis `node tests/adapters.mjs` | Adaptateurs Claude et compatible OpenAI contre un faux fournisseur local : boucle d’outils, tokens, coût, erreurs, embeddings et recherche par le sens, tarifs automatiques et comparatif (serveur lancé avec `OPERIA_PRICES_URL=http://127.0.0.1:4799/api/v1/models`, script avec `FAKE_PRICES=1`) |

## Publier une version

`operia` et `create-operia` partent ensemble sur npm, avec le même numéro, quand un tag `vX.Y.Z` est poussé (`.github/workflows/publish.yml`). Depuis `main`, tout étant enregistré :

```bash
node scripts/release.mjs 0.2.0
```

La commande met les trois `package.json` à jour, enregistre et crée le tag, sans rien pousser ; elle affiche ensuite la commande qui lance la publication. GitHub Actions vérifie alors le tag, relance les scénarios, installe le paquet comme chez un utilisateur, publie sur npm, puis crée la version sur GitHub. Un numéro comme `0.2.0-beta.1` part sous l'étiquette `next`. Une version publiée sur npm ne se remplace pas.

**Avant la première version :**

1. Relire les mentions des paquets tiers. `pnpm build` les écrit dans `packages/operia/THIRD-PARTY-NOTICES.txt`, joint au paquet npm : nom, version, licence, dépôt et texte de licence de chaque paquet embarqué. Si le build annonce un texte introuvable, l'ajouter dans `packages/operia/scripts/licences/` ; sans lui, ou sans le fichier, le workflow refuse de publier.
2. Pousser le tag `v0.1.0`. Le workflow construit et essaie les paquets, puis s'arrête : npm n'accepte de reconnaître un workflow que pour un paquet qui existe déjà.
3. Télécharger les deux fichiers construits et les publier à la main :

   ```bash
   gh run download --name paquets --dir paquets
   npm publish ./paquets/operia-0.1.0.tgz --access public
   npm publish ./paquets/create-operia-0.1.0.tgz --access public
   ```

4. Sur npmjs.com, dans les réglages de **chacun** des deux paquets, ajouter un « Trusted Publisher » GitHub Actions : dépôt `mahmoud-nb/operia`, workflow `publish.yml`, environnement `npm`, action `npm publish` autorisée. Il expire s'il ne sert pas dans les deux jours : l'ajouter juste avant la version suivante.
5. Relancer le workflow : il voit que la version est en ligne et crée la version sur GitHub.

## Site

Chaque envoi sur `main` vérifie et construit `site/`, puis le met en ligne sur GitHub Pages (`.github/workflows/pages.yml`). Tant que Pages n'est pas activé (*Settings › Pages › Source : GitHub Actions*), le site est seulement construit.

## Renommer le produit

Le nom est centralisé : `BRAND` dans `packages/operia/server/core/paths.ts`, le champ `name` et la clé `bin` des deux `package.json`, et le nom du fichier `bin/operia.mjs`.

## Licence

Le code source d'Operia est public, sous [Business Source License 1.1](LICENSE) (`BUSL-1.1`). Ce n'est pas une licence open source. En résumé :

- lire, modifier, redistribuer et essayer Operia est libre, simulation comprise ;
- l'utiliser pour de vrai est **gratuit pour une personne qui gère une seule entreprise, la sienne** ;
- il faut une licence commerciale pour gérer des clients ou plusieurs entreprises, travailler à plusieurs, proposer Operia comme service hébergé, ou utiliser une fonction que la documentation réserve à une clé de licence : la liste est dans le guide [Licence et offres](packages/operia/catalog/docs/fr/09-licence.md) ;
- chaque version passe sous licence Apache 2.0 trois ans après sa publication.

Ce résumé n'a pas de valeur juridique : seul le fichier [LICENSE](LICENSE) fait foi. Licences commerciales : licensing@surgeup.org.
