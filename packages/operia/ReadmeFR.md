# Operia

[English](README.md) · **Français**

**Le système d'exploitation de votre business.** Un orchestrateur comprend vos demandes, planifie le travail et le confie à des agents IA spécialisés, à partir d'une mémoire commune de votre entreprise. Tout tourne en local ; rien ne sort sans votre validation.

```bash
npx operia start
```

Le serveur démarre sur votre machine et ouvre l'interface (http://localhost:4747).
Pour un dossier de travail dédié :

```bash
npx create-operia mon-business
cd mon-business
npm run start
```

Node.js 22.16 ou plus récent. Aucune autre dépendance : la base de données est par défaut le SQLite intégré à Node. PostgreSQL et MySQL / MariaDB sont aussi pris en charge (voir « Base de données »).

## Ce que fait Operia

- **Orchestrateur** — votre seul interlocuteur : il comprend, propose un plan, délègue, contrôle la qualité, conseille.
- **Agents** — des spécialistes répartis en six départements : ventes, marketing, produit, productivité, IT, finance.
- **Skills** — des compétences réutilisables au format `SKILL.md` (procédure, critères de qualité, format attendu).
- **Mémoire** — la connaissance de l'entreprise : documents Markdown et graphe d'entités, avec une recherche hybride (sens + mots-clés) sur les documents, entités, sources, livrables et décisions.
- **Gouvernance** — trois niveaux (lecture, préparation, exécution) et validation humaine de toute action externe.
- **Résultats réels** — l'engagement des publications et les réponses aux emails sont mesurés après coup : la boucle d'amélioration repose sur des faits.
- **Hooks** — des automatisations déterministes : un événement déclenche une action, sans appel au modèle.
- **Connecteurs** — un catalogue centralisé fondé sur MCP ; Operia est lui-même un serveur MCP pour Claude Code, Claude Desktop ou Cowork.

## Modèles

Operia fonctionne avec Claude (Anthropic), OpenAI, Gemini, Mistral, DeepSeek, Groq, OpenRouter, Ollama et tout service compatible « Chat Completions ». Chaque agent demande un *niveau* (raisonnement, équilibré, rapide) ; une stratégie choisit le modèle de chaque niveau — *Qualité d'abord*, *Équilibrée* (le moins cher des modèles éprouvés) ou *Économie* — avec repli automatique si un fournisseur échoue et, en option, reprise des étapes jugées faibles par un modèle plus puissant.

Sans clé API, le **mode simulation** permet de parcourir tout le circuit hors ligne et sans coût : les agents partent de votre activité et de vos objectifs, et vous faites avancer le temps pour voir un marché simulé réagir. Une démonstration prête à explorer se crée en un clic.

Chaque tarif indique sa source (catalogue Operia vérifié, catalogue public d'OpenRouter, saisie manuelle, modèle local) et se met à jour avec « Tester et découvrir les modèles ». L'onglet *Comparatif des modèles* met côte à côte tarifs, coût d'une exécution type et résultats observés.

## Langues

L'interface est disponible en **anglais** (par défaut), **français** et **arabe** (affichage de droite à gauche) ; la langue se choisit dans *Réglages › Préférences*. Chaque business a en plus sa **langue de travail** : les agents y rédigent livrables, publications et mémoire, quelle que soit la langue de l'interface.

## Commandes

| Commande | Rôle |
|---|---|
| `operia start [--dir <chemin>] [--port <n>] [--no-open]` | Démarre le serveur et ouvre l'interface |
| `operia open [--dir <chemin>] [--port <n>] [--no-open]` | Ouvre l'interface d'un Operia déjà démarré et fait reconnaître le navigateur |
| `operia init [dossier] [--db <adresse>]` | Crée un workspace et demande quelle base de données utiliser |
| `operia db` | Indique la base de données du workspace |
| `operia update [--check]` | Vérifie la dernière version publiée et l'installe dans le workspace (ou indique la commande) |
| `operia mcp` | Affiche la commande, avec le jeton, qui branche Claude Code ou un autre client MCP |

Le workspace est le dossier courant s'il contient `operia.json`, sinon `~/.operia`.

## Vos données

Tout reste sur votre machine, dans le workspace :

| Chemin | Contenu |
|---|---|
| `data/operia.db` | Base SQLite par défaut : business, agents, tâches, journal |
| `data/database.json` | Adresse de la base PostgreSQL ou MySQL / MariaDB, si vous en utilisez une (chiffrée) |
| `data/.secret` | Clé de chiffrement des clés API et de la double authentification — à sauvegarder avec la base |
| `data/access.json` | Empreintes des navigateurs reconnus. Supprimez-le pour tous les déconnecter et changer le jeton MCP |
| `data/reviews.json` | Adresse publique des liens de relecture envoyés aux clients |
| `data/team.json` | Mode équipe seulement : comptes, rôles et business accessibles. Mots de passe et codes de secours n’y figurent que sous forme d’empreintes ; les clés de double authentification y sont chiffrées |
| `data/backups/` | Copies de la base SQLite faites avant chaque migration (les cinq dernières) |
| `businesses/<code>/memory/*.md` | La mémoire métier, en Markdown |
| `businesses/<code>/outputs/` | Les livrables des agents |

Le serveur n'écoute que sur `127.0.0.1`. Il ne répond qu'aux navigateurs ouverts par `operia start` ou `operia open` (aucun mot de passe) et, pour MCP, aux assistants munis du jeton du workspace. Ce jeton permet de préparer, jamais de valider. Pour travailler à plusieurs, *Réglages › Équipe* active des comptes avec quatre rôles, et une adresse HTTPS de votre réseau (guide *Travailler en équipe*, dans la documentation de l’application). Un client relit des contenus par un lien, sans compte ; l'adresse qui lui est réservée n'ouvre que cette page (guide *Faire relire par un client*). Une protection a ses limites : un programme lancé sous votre propre compte peut lire vos fichiers, dont la clé `data/.secret`.

## Base de données

SQLite, intégré, convient à un usage sur une machine. Pour une base sur un serveur, Operia fonctionne aussi avec **PostgreSQL** (13+) et **MySQL / MariaDB** (MySQL 8.0.13+, MariaDB 10.5+), sur une base vide réservée à Operia :

- à la création : `operia init --db postgresql://utilisateur:motdepasse@serveur:5432/operia` (ou `mysql://…`), ou la question posée par `operia init` ;
- ensuite, avec copie des données et bascule sans redémarrage : *Réglages › Espace de travail › Base de données* (la base d'origine reste intacte) ;
- sur un serveur : la variable `OPERIA_DATABASE_URL`, prioritaire.

MongoDB n'est pas pris en charge (Prisma 7 ne le propose pas).

## Mises à jour

Operia vérifie chaque jour si une nouvelle version est publiée sur npm et le signale dans l'interface. Dans un workspace créé par `npx create-operia`, *Réglages › Espace de travail* l'installe et redémarre Operia en deux clics ; sinon, la commande à lancer est indiquée. En ligne de commande : `operia update`. Avant de migrer une base SQLite, une copie est faite dans `data/backups` ; les nouveautés de la version s'affichent après la mise à jour, avec la possibilité de revenir à la précédente. `OPERIA_UPDATE_CHECK=0` désactive la vérification automatique.

## Licence

Le code source d'Operia est public, sous [Business Source License 1.1](LICENSE) (`BUSL-1.1`). Ce n'est pas une licence open source. En résumé :

- lire, modifier, redistribuer et essayer Operia est libre, simulation comprise ;
- l'utiliser pour de vrai est **gratuit pour une personne qui gère une seule entreprise, la sienne** ;
- il faut une licence commerciale pour gérer des clients ou plusieurs entreprises, travailler à plusieurs, proposer Operia comme service hébergé, ou utiliser une fonction que la documentation réserve à une clé de licence : la liste est dans le guide [Licence et offres](https://github.com/mahmoud-nb/operia/blob/main/packages/operia/catalog/docs/fr/09-licence.md) ;
- chaque version passe sous licence Apache 2.0 trois ans après sa publication.

Ce résumé n'a pas de valeur juridique : seul le fichier [LICENSE](LICENSE) fait foi. Licences commerciales : licensing@surgeup.org.
