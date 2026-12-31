---
title: Ligne de commande
---
# Ligne de commande

Avec `npx`, faites précéder chaque commande : `npx operia start`. Dans un espace créé par `create-operia`, `npm run start` suffit.

## operia start

Démarre le serveur et ouvre l'interface.

| Option | Effet |
|---|---|
| `--dir <chemin>` | Espace de travail à utiliser. Par défaut : le dossier courant s'il contient `operia.json`, sinon `~/.operia`. |
| `--port <n>` | Port souhaité. Par défaut : 4747, ou le premier port libre suivant. |
| `--no-open` | N'ouvre pas le navigateur et affiche le lien d'ouverture, valable cinq minutes et une seule fois. |
| `--db <adresse>` | Base de données à utiliser à la place de SQLite. |

## operia open

Ouvre l'interface d'un Operia déjà démarré et fait reconnaître ce navigateur. Aucun mot de passe n'est demandé. Accepte `--dir`, `--port` et `--no-open`.

## operia init

```bash
operia init mon-business
```

Crée un espace de travail dans le dossier indiqué et demande quelle base de données utiliser. Avec `--db`, la question n'est pas posée.

## operia db

Indique la base de données de l'espace de travail. Le mot de passe n'est jamais affiché.

## operia update

Vérifie la dernière version publiée et l'installe si l'espace a été créé par `create-operia`. Sinon, la commande à lancer s'affiche. `--check` se limite à vérifier.

## operia mcp

Affiche la commande, avec votre jeton, qui branche Claude Code ou un autre client MCP. Voir [Connecteurs, MCP et Claude](../connecteurs/).

## Variables d'environnement

| Variable | Effet |
|---|---|
| `OPERIA_DATABASE_URL` | Impose la base de données et prime sur le réglage de l'espace de travail. |
| `OPERIA_LICENSE` | Contenu de votre licence ; passe avant celle installée dans *Réglages › Licence*. Voir [Licence et offres](../licence/). |
| `OPERIA_UPDATE_CHECK=0` | Désactive la vérification quotidienne des mises à jour. |
