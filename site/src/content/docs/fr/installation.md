---
title: Installer Operia
---
# Installer Operia

Il faut **Node.js 22.16 ou plus récent**, et rien d'autre : la base de données est déjà incluse.

## Lancer Operia

```bash
npx operia start
```

Le serveur démarre sur votre machine et ouvre l'interface dans votre navigateur, à l'adresse `http://localhost:4747`. Votre navigateur est reconnu d'office : il n'y a ni compte ni mot de passe.

Vos données sont rangées dans le dossier `.operia` de votre compte utilisateur.

## Choisir le dossier de travail

Pour garder les données dans un dossier précis, créez un espace dédié :

```bash
npx create-operia mon-business
cd mon-business
npm run start
```

C'est aussi l'installation la plus simple à mettre à jour : un bouton dans *Réglages › Espace de travail* installe la nouvelle version, puis redémarre Operia.

## Premiers pas

1. **Essayez la démonstration.** À la création d'un business, un commerce fictif avec un mois d'activité se crée en un clic. Aucune clé n'est nécessaire.
2. **Décrivez votre activité.** Le parcours compte six étapes et lit d'abord vos sources : site web, dossier, notes. Voir [Démarrer un business](/docs/demarrer/).
3. **Branchez un modèle d'IA** quand vous voulez travailler pour de bon, dans *Réglages › Modèles & clés API*.

## Choisir un modèle d'IA

Sans clé, Operia fonctionne en **simulation** : rien n'est envoyé, rien n'est facturé, et les prospects sont inventés. Pour un vrai travail, il faut un fournisseur :

| Besoin | Piste |
|---|---|
| Garder les textes sur sa machine | **Ollama**, avec un ordinateur assez puissant |
| Commencer avec un petit budget | **DeepSeek**, ou un modèle peu coûteux via **OpenRouter** |
| Profiter de la recherche web sans rien ajouter | **Claude** |
| Utiliser un compte déjà ouvert | **OpenAI**, **Gemini**, **Mistral**, **Groq**, ou tout service compatible « Chat Completions » |

Avec un autre fournisseur que Claude, activez le connecteur Tavily ou Brave Search pour que les agents puissent chercher sur le web.

La clé est chiffrée sur votre disque et n'est jamais réaffichée. Operia estime le coût de chaque travail, et vous pouvez fixer un budget mensuel par business.

## Utiliser une base de données existante

SQLite convient à un usage sur une machine. Pour une base sur un serveur, indiquez son adresse à la création :

```bash
operia init mon-business --db postgresql://utilisateur:motdepasse@serveur:5432/operia
```

PostgreSQL 13, MySQL 8.0.13, MariaDB 10.5 ou plus récents sont pris en charge. La base doit être vide et réservée à Operia. Le passage de l'une à l'autre se fait aussi plus tard, avec copie des données : voir [Vos données](/docs/donnees/).

## Si quelque chose bloque

- **« Operia demande Node.js 22.16 ou plus récent »** : vérifiez votre version avec `node --version`, puis mettez Node.js à jour.
- **Le port 4747 est occupé** : Operia prend le premier port libre suivant et affiche l'adresse. Vous pouvez aussi le choisir avec `--port`.
- **Le navigateur n'est pas reconnu** : lancez `operia open` pendant qu'Operia tourne. Un lien à usage unique ouvre l'interface.
