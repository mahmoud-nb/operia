---
title: Vos données
---
# Vos données

Tout est rangé dans votre espace de travail, sur votre machine. Vous pouvez le copier, le sauvegarder ou le supprimer comme n'importe quel dossier.

## Où se trouve quoi

| Chemin | Contenu |
|---|---|
| `data/operia.db` | Base SQLite : business, agents, tâches, journal. |
| `data/database.json` | Adresse de votre base PostgreSQL, MySQL ou MariaDB, chiffrée. |
| `data/.secret` | Clé qui chiffre vos clés API et la double authentification. |
| `data/access.json` | Empreintes des navigateurs reconnus. |
| `data/license.json` | Votre licence, si vous en avez une, et les business qu'elle couvre. |
| `data/backups/` | Copies de la base SQLite faites avant une mise à jour de sa structure (les cinq dernières). |
| `businesses/<code>/memory/*.md` | La mémoire de l'entreprise, en Markdown. |
| `businesses/<code>/outputs/` | Les livrables des agents. |

## Ce qui sort de votre machine

- **Le contexte d'une tâche** part vers le fournisseur d'IA que vous avez configuré. Avec un modèle local comme Ollama, il reste sur votre ordinateur.
- **Les recherches et les pages lues** par les agents passent par le web, comme dans un navigateur.
- **Les connecteurs** que vous ajoutez échangent avec leurs services. Un outil qui modifie quelque chose attend votre validation.
- **Une vérification quotidienne** demande au registre npm s'il existe une nouvelle version, sans rien envoyer sur votre espace de travail. Elle se désactive.

## Sauvegarder

Copiez tout le dossier de l'espace de travail, quand Operia est arrêté. Gardez toujours `data/.secret` **avec** la base : sans ce fichier, les clés API enregistrées sont illisibles.

Avec PostgreSQL, MySQL ou MariaDB, sauvegardez la base avec vos outils habituels avant chaque mise à jour d'Operia.

## Changer de base de données

Dans *Réglages › Espace de travail › Base de données*, Operia teste la connexion sans rien écrire, copie vos données, vérifie la copie, puis bascule sans redémarrage. La base d'origine reste intacte et vous pouvez y revenir.

## Ce que cette protection ne couvre pas

Le serveur n'écoute que sur votre machine et ne répond qu'aux navigateurs que vous avez ouverts. Un programme lancé sous votre propre compte peut toutefois lire vos fichiers, dont `data/.secret`. Protégez donc votre session comme vous le feriez pour vos autres documents de travail.
