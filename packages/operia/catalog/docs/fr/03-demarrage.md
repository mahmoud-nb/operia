---
title: Démarrer un business
order: 3
---
# Démarrer un business

Le parcours d'initialisation compte six étapes. Il ne pose pas cinquante questions : l'orchestrateur apprend d'abord de vos sources.

1. **Identité** — nom, activité en une ou deux phrases, site, langue de travail. Un modèle métier vous est suggéré.
2. **Découverte** — indiquez où se renseigner : site web, dossier local, dépôt GitHub, note collée.
3. **Questions ciblées** — l'orchestrateur ne demande que ce que les sources ne disent pas : clients ciblés, concurrents, tarifs, avantages.
4. **Validation** — vous relisez le résumé de votre business.
5. **Agents** — vous choisissez les départements et agents à activer. Si votre activité ou vos objectifs demandent de trouver des entreprises, des boutiques ou des revendeurs, les agents de prospection sont proposés d'avance, avec la mention « utile pour vos objectifs ».
6. **Activation** — l'orchestrateur propose des objectifs et un plan d’action ; vous ajustez et activez.

## Essayer sans clé API

Sans modèle IA configuré, Operia fonctionne en **mode simulation** : aucun texte n'est envoyé à un modèle et rien n'est facturé.

- **Démonstration** : à la création d'un business, un commerce fictif avec un mois d'activité se crée en un clic.
- **Votre propre business** : les agents préparent plans, emails et publications d'après votre description, vos réponses et vos objectifs. Les prospects sont inventés et signalés comme simulés.
- **Marché simulé** : validez les éléments préparés, marquez-les comme réalisés, puis avancez d'un jour, d'une semaine ou d'un mois depuis le *Tableau de bord*. Des prospects répondent, refusent, hésitent ou passent commande.

Avant de travailler pour de bon, *Réglages › Business › Données simulées* supprime tout ce qui a été inventé. Le temps simulé s'arrête dès qu'un modèle est configuré.

## Ce que l'outil doit savoir

Identité et positionnement · marché et concurrents · produits, services et tarifs · clients et prospects · objectifs commerciaux · processus internes · outils et ressources · résultats et décisions.

La page *Mon entreprise* affiche la **complétude du contexte**. Quand une information manque — le tarif d'un produit, par exemple — un conseil vous le signale.

## Langues

- La **langue de l'interface** (anglais, français ou arabe) se choisit dans *Réglages › Préférences*.
- Chaque business a sa **langue de travail** : les agents y rédigent livrables, publications et mémoire, quelle que soit la langue de l'interface.

## Reprendre le travail déjà fait avec Claude Code

En désignant un dossier local, Operia lit `CLAUDE.md`, `.claude/agents/`, `.claude/skills/`, les réglages et la configuration MCP. Vous choisissez quoi importer :

- les **skills** deviennent des compétences Operia, au même format ;
- les **agents** sont importés désactivés et en lecture seule, à relire avant usage.

## Modèles métier

SaaS, e-commerce, agence, conseil, commerce local, générique. Un modèle métier fournit des agents adaptés, des compétences, des indicateurs et des modèles de mission. La liste est ouverte : un modèle métier est un simple fichier JSON du catalogue.

## Premières demandes à essayer

- « Je veux trouver de nouveaux clients pour mon produit. »
- « Prépare des posts LinkedIn pour cette semaine. »
- « Renseigne-toi sur l'entreprise Exemple et dis-moi si elle est une bonne cible. »
- « Comment mieux me présenter sur le web ? »

## Base de données

Par défaut, Operia utilise **SQLite**, intégré : aucun serveur à installer, tout tient dans le dossier `data` du workspace. Pour une base sur un serveur, sauvegardée ou surveillée par votre infrastructure, Operia fonctionne aussi avec **PostgreSQL** (13 ou plus récent) et **MySQL / MariaDB** (MySQL 8.0.13 ou plus récent, MariaDB 10.5 ou plus récent). La base doit exister, être vide et réservée à Operia ; l'utilisateur doit pouvoir y créer des tables.

- **À la création du workspace** : `operia init` demande quelle base utiliser, ou `operia init --db postgresql://utilisateur:motdepasse@serveur:5432/operia` (ou `mysql://…`).
- **Plus tard, avec vos données** : *Réglages › Espace de travail › Base de données*. Operia teste d'abord la connexion sans rien écrire, puis copie vos données dans la nouvelle base, vérifie la copie et l'utilise aussitôt, sans redémarrage. La base d'origine n'est pas modifiée : elle reste une sauvegarde et vous pouvez y revenir. Une base qui contient déjà des données Operia peut aussi être reprise telle quelle.
- **Sur un serveur** : la variable d'environnement `OPERIA_DATABASE_URL` impose la base et prime sur le réglage du workspace.

L'adresse de connexion est enregistrée chiffrée dans `data/database.json` ; le mot de passe n'est jamais affiché. Les clés API restent chiffrées avec la clé du workspace (`data/.secret`) : sauvegardez ce fichier avec la base. `operia db` indique la base utilisée.

MongoDB n'est pas pris en charge : le moteur de données d'Operia (Prisma 7) ne le propose pas.

## Mises à jour

Operia vérifie une fois par jour si une nouvelle version est publiée (auprès du registre npm, sans rien envoyer sur votre workspace) et le signale en bas de la barre latérale. *Réglages › Espace de travail › Version et mises à jour* indique la version installée et ce qu'il faut faire :

- **Workspace créé par `npx create-operia`** : un bouton installe la nouvelle version, puis un autre redémarre Operia.
- **Autres installations** (globale, `npx operia`, sources) : la commande à lancer, prête à copier.
- En ligne de commande : `operia update` (ou `operia update --check` pour seulement vérifier).

Au redémarrage, si la base SQLite doit changer de structure, une copie est faite avant, dans `data/backups` (les cinq dernières sont gardées). Avec PostgreSQL ou MySQL / MariaDB, sauvegardez la base vous-même avant de mettre à jour. Après une mise à jour, Operia affiche les nouveautés de la version et permet de revenir à la précédente.

Pour ne jamais vérifier automatiquement : décochez l'option dans les Réglages, ou définissez `OPERIA_UPDATE_CHECK=0`.
