---
name: lead-qualification
title: Qualification de prospect
description: Évaluer si un prospect mérite un effort commercial, selon son adéquation à l'offre, son besoin et sa capacité à acheter.
category: sales
tools: memory_search, entity_save
---
## Quand l'utiliser
Dès qu'un prospect entre dans la mémoire, avant de préparer une prise de contact.

## Procédure
Évaluer quatre dimensions, chacune notée de 0 à 25 :
1. **Adéquation** — le prospect appartient-il à un segment cible ?
2. **Besoin** — a-t-il visiblement le problème que l'offre résout ? Quels indices ?
3. **Capacité** — taille, budget probable, maturité : peut-il acheter cette offre à ce prix ?
4. **Moment** — existe-t-il un déclencheur actuel (projet, changement, actualité) ?

Total sur 100 : 70 et plus = prioritaire · 40 à 69 = à nourrir · moins de 40 = écarter pour l'instant.

Mettre à jour l'entité : `entity_save` avec data = { score, qualification, raisons, prochaine_action }.

## Critères de qualité
- Chaque note est justifiée par un fait, pas par une impression.
- Les informations manquantes sont listées : elles deviennent les questions du premier échange.
- La recommandation est tranchée.

## Format attendu
Fiche courte : verdict en une ligne, tableau des quatre dimensions, informations manquantes, prochaine action.
