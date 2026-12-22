---
title: Personnaliser et automatiser
order: 5
---
# Personnaliser et automatiser

## Agents

Dans *Équipe d'agents*, chaque agent a sa fiche : mission, instructions, niveau de modèle, compétences, outils autorisés, permissions, critères de performance, tâches, statistiques et historique d'exécution — avec, pour chaque exécution, la raison du choix de l'agent et du modèle.

Modifier le comportement d'un agent crée une **nouvelle version** ; l'onglet *Versions* permet de restaurer une version antérieure.

## Compétences

Une compétence (ou « skill ») est un paquet autonome, au format `SKILL.md` :

- quand l'utiliser ;
- la procédure, étape par étape ;
- les critères de qualité ;
- le format attendu, et si possible un exemple.

Une même compétence sert plusieurs agents. L'orchestrateur lit la description des compétences pour choisir laquelle appliquer à chaque étape : soignez-la.

## Modèles de mission

Un modèle de mission (ou « workflow ») est un plan prêt à relancer, préparé **sans appel au modèle d'IA** : plus rapide, moins cher et plus prévisible qu'un plan reconstruit à chaque fois. Lancez-en un depuis la conversation ou depuis *Automatisations* ; le plan vous est présenté pour validation.

**Éditeur visuel.** Dans *Automatisations › Modèles de mission*, créez un modèle ou ouvrez-en un pour le modifier. L'éditeur affiche le flux de haut en bas : lancement, paramètres, étapes, livrables. Cliquez sur un bloc pour le modifier dans le panneau latéral ; insérez une étape avec les boutons **+**, réordonnez les étapes par glisser-déposer (ou avec les flèches), dupliquez-les ou supprimez-les. Pour chaque étape : l'agent, la compétence, les consignes, le résultat attendu et pourquoi cet agent. Chaque étape reçoit automatiquement les livrables des précédentes.

- **Les paramètres** sont ce qui change d'un lancement à l'autre (un segment, un produit, un thème). Ils sont demandés au lancement et s'insèrent dans les textes en un clic.
- **Vérification en direct** : agent ou consignes manquants, paramètre inconnu, agent ou compétence désactivés… Les erreurs bloquent l'enregistrement ; les avertissements signalent ce qui mérite d'être vérifié.
- **Aperçu** : le plan tel qu'il sera proposé, avec des valeurs d'exemple.
- **Lancement** : à la main, par l'orchestrateur (qui voit vos modèles de mission), ou par une automatisation ajoutée depuis l'éditeur (un événement ou une date fixe).
- **Contrôle de l'exécution** : une étape peut attendre votre validation avant de démarrer. La mission se met alors en pause : vous relisez les livrables obtenus, puis vous continuez (avec une consigne pour la suite si besoin) ou vous arrêtez. Une étape peut aussi ne s'exécuter que sous condition, selon un paramètre (décidé au lancement) ou selon le résultat des étapes précédentes (vérifié par l'orchestrateur juste avant l'étape). Dans le flux, la pause apparaît sur le lien qui précède l'étape, et une étape conditionnelle a un contour en pointillés.
- **Le décrire à l'orchestrateur** : écrivez en une phrase ce que le modèle de mission doit permettre ; l'orchestrateur rédige les étapes avec vos agents, et vous les ajustez avant d'enregistrer.

Un modèle de mission du catalogue que vous modifiez devient votre version, avec le même identifiant : les automatisations qui le lancent continuent de fonctionner, et vous pouvez revenir à la version du catalogue à tout moment. Vous pouvez aussi dupliquer un modèle de mission, le masquer (il n'est plus proposé ni lancé) ou supprimer ceux que vous avez créés.

## Règles

Une règle (ou « hook ») relie un événement à une action, sans appel au modèle d'IA.

| Événement | Action |
|---|---|
| Business initialisé | Analyser le contexte |
| Nouveau produit ajouté | Proposer une analyse marketing |
| Prospect découvert | Déclencher sa qualification |
| Contenu validé | Autoriser sa publication |
| Tâche terminée | Actualiser le plan d'action |
| Contexte incomplet | Alerter l'utilisateur |
| Chaque semaine | Préparer le rapport hebdomadaire |

Vous pouvez désactiver une règle, en créer d'autres, et régler le jour et l'heure des règles planifiées.

## Conseils

La page *Conseils* signale ce qui mérite votre attention : information manquante, opportunité, risque, agent à améliorer, coût anormal, tâche répétitive à automatiser. La détection courante est gratuite et n'appelle aucun modèle d'IA. Chaque conseil indique **pourquoi** il existe, propose une action, et se referme seul quand sa cause disparaît. La *revue stratégique*, à la demande, fait intervenir le modèle.

## Coûts

*Historique et coûts* détaille chaque travail : agent, compétence, modèle, tokens, coût estimé. Pour réduire la dépense : confiez les agents au niveau « Équilibré » ou « Rapide » quand la qualité tient, préférez les modèles de mission aux plans sur mesure, et laissez désactivées les règles planifiées dont vous n'avez pas l'usage.

Chaque modèle a un seul tarif, quel que soit le niveau qui l'utilise : un niveau plus élevé coûte plus cher par exécution parce qu'il réfléchit plus longtemps, pas parce que le prix change. Chaque tarif indique sa source : **catalogue Operia** (vérifié sur la page officielle du fournisseur), **OpenRouter** (catalogue public, appliqué seulement si le nom correspond exactement, à vérifier), **saisi par vous** (jamais écrasé) ou **modèle local** (gratuit). « Tester et découvrir les modèles » met aussi les tarifs à jour ; quand un tarif saisi diffère de la référence, Operia le signale seulement. L'onglet **Comparatif des modèles** met côte à côte les tarifs, le coût d'une exécution type dans votre espace de travail et ce qui a été observé dans l'historique (coût, durée, échecs, notes).
