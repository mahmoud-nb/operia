---
title: Personnaliser et automatiser
order: 5
---
# Personnaliser et automatiser

## Agents

Dans l'*Agent Studio*, chaque agent a sa fiche : mission, instructions, niveau de modèle, skills, outils autorisés, permissions, critères de performance, tâches, statistiques et historique d'exécution — avec, pour chaque exécution, la raison du choix de l'agent et du modèle.

Modifier le comportement d'un agent crée une **nouvelle version** ; l'onglet *Versions* permet de restaurer une version antérieure.

## Skills

Un skill est un paquet autonome, au format `SKILL.md` :

- quand l'utiliser ;
- la procédure, étape par étape ;
- les critères de qualité ;
- le format attendu, et si possible un exemple.

Un même skill sert plusieurs agents. L'orchestrateur lit la description des skills pour choisir lequel appliquer à chaque étape : soignez-la.

## Workflows

Un workflow est un plan de mission type, instancié **sans appel au modèle** : plus rapide, moins cher et plus prévisible qu'un plan reconstruit à chaque fois. Lancez-en un depuis la conversation ou depuis *Automatisations* ; le plan vous est présenté pour validation.

## Hooks

Un hook relie un événement à une action, de façon déterministe.

| Événement | Action |
|---|---|
| Business initialisé | Analyser le contexte |
| Nouveau produit ajouté | Proposer une analyse marketing |
| Prospect découvert | Déclencher sa qualification |
| Contenu validé | Autoriser sa publication |
| Tâche terminée | Actualiser le roadmap |
| Contexte incomplet | Alerter l'utilisateur |
| Chaque semaine | Préparer le rapport hebdomadaire |

Vous pouvez désactiver un hook, en créer d'autres, et régler le jour et l'heure des hooks planifiés.

## Conseils

Le Business Advisor signale ce qui mérite votre attention : information manquante, opportunité, risque, agent à améliorer, coût anormal, tâche répétitive à automatiser. La détection courante est déterministe et gratuite. Chaque conseil indique **pourquoi** il existe, propose une action, et se referme seul quand sa cause disparaît. La *revue stratégique*, à la demande, fait intervenir le modèle.

## Coûts

Le *Journal d'activités* détaille chaque exécution : agent, skill, modèle, tokens, coût estimé. Pour réduire la dépense : confiez les agents au niveau « Équilibré » ou « Rapide » quand la qualité tient, préférez les workflows aux plans sur mesure, et laissez désactivés les hooks planifiés dont vous n'avez pas l'usage.

Chaque modèle a un seul tarif, quel que soit le niveau qui l'utilise : un niveau plus élevé coûte plus cher par exécution parce qu'il réfléchit plus longtemps, pas parce que le prix change. Chaque tarif indique sa source : **catalogue Operia** (vérifié sur la page officielle du fournisseur), **OpenRouter** (catalogue public, appliqué seulement si le nom correspond exactement, à vérifier), **saisi par vous** (jamais écrasé) ou **modèle local** (gratuit). « Tester et découvrir les modèles » met aussi les tarifs à jour ; quand un tarif saisi diffère de la référence, Operia le signale seulement. L'onglet **Comparatif des modèles** met côte à côte les tarifs, le coût d'une exécution type dans votre espace de travail et ce qui a été observé dans le journal (coût, durée, échecs, notes).
