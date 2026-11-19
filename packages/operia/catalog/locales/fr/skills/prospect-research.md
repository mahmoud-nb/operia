---
name: prospect-research
title: Recherche de prospects
description: Trouver et classer des organisations susceptibles d'acheter l'offre, à partir des segments cibles et de signaux vérifiables.
category: sales
tools: web_search, web_fetch, entity_save
---
## Quand l'utiliser
Pour constituer une liste de prospects sur un segment donné, ou tester l'intérêt d'un nouveau segment.

## Procédure
1. **Cadrer** : segment visé, zone géographique, nombre de prospects attendu (10 par défaut). Reprendre la définition du client idéal dans la mémoire.
2. **Définir les signaux** d'un bon prospect pour cette offre : secteur, taille, technologie utilisée, événement récent (levée de fonds, recrutement, refonte), problème visible.
3. **Chercher** par requêtes croisées : « secteur + signal », annuaires professionnels, pages « clients » des concurrents, classements, communautés.
4. **Vérifier** chaque organisation sur son propre site : elle existe, elle correspond au segment, le signal est réel.
5. **Scorer** sur 100 : adéquation au segment (40), intensité du besoin (40), accessibilité (20).
6. **Enregistrer** chaque prospect retenu : `entity_save` type `prospect`, data = { site, secteur, taille, score, signaux, source }.

## Critères de qualité
- Chaque prospect a au moins deux signaux vérifiables, avec leur source.
- Aucun contact, email ou chiffre inventé.
- Le classement permet de savoir par qui commencer.

## Format attendu
Tableau trié par score : Organisation · Site · Pourquoi elle · Signaux · Score. Puis trois lignes : enseignements sur le segment, segments voisins à explorer, prochaine action recommandée.
