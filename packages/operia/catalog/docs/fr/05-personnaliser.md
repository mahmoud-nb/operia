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

## Routines

*Une routine commune à plusieurs business demande une licence Pro ou Agence, comme la lecture des résultats par les connecteurs : voir « Licence et offres ».*

Une routine enchaîne plusieurs étapes à un rythme donné : à la demande, chaque jour, chaque semaine ou chaque mois. Partez d'un modèle (contenus de la semaine, prospection, relances, veille concurrentielle, rapport client du mois), composez la vôtre dans *Automatisations › Routines*, ou demandez-la à l'orchestrateur : « Chaque lundi, trouve un sujet d'actualité et écris deux publications ».

| Étape | Ce qui se passe |
|---|---|
| Recherche ciblée, prospects, autre travail | Un agent fait le travail et transmet son résultat à l'étape suivante. |
| Emails, publications | Un agent écrit ; chaque élément attend votre accord dans *Valider et publier*. |
| Modèle de mission | Toutes les étapes d'un modèle existant. |
| Lire les résultats | Operia lit dans vos connecteurs les réactions et les réponses obtenues. |
| Rapport client | Operia prépare le rapport de la période, sans appel au modèle d'IA. |

- **Pour qui** : un seul business, une sélection, ou tous les business actifs. Une routine globale fait un passage séparé dans chacun, avec sa mémoire, ses agents et son budget. Deux business au plus avancent en même temps, les autres attendent leur tour.
- **Sous votre contrôle** : une routine est toujours créée arrêtée. L'activer, c'est accepter qu'elle consomme des tokens à chaque passage. Rien n'est envoyé ni publié sans votre validation, et une étape peut attendre votre accord ou dépendre d'une condition.
- **Sans accumulation** : tant qu'un passage n'est pas terminé, le suivant ne démarre pas. Operia doit être ouvert à l'heure prévue ; si l'ordinateur était éteint, la routine se rattrape une seule fois au démarrage.
- **Sans répétition** : chaque passage connaît les précédents, pour ne pas proposer deux fois le même sujet.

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

## Budget par client

*Demande une licence Pro ou Agence : voir « Licence et offres ».*

Chaque business peut avoir son budget mensuel, dans *Journal d'activités › Coûts et budget*. Il porte sur le coût estimé des modèles d'IA, en dollars comme chez les fournisseurs, et repart à zéro le premier du mois.

- Un **avertissement** arrive à 80 % du budget, ou au seuil que vous choisissez.
- Au plafond, **les agents de ce business s'arrêtent** ; ceux des autres business continuent. Une mission en cours se met en pause sans rien perdre et reprend quand vous augmentez le budget, ou le mois suivant. L'agent au travail quand le plafond est atteint termine sa réponse : la dépense peut donc le dépasser légèrement.
- Vous pouvez préférer être **seulement averti**.
- Un modèle sans tarif connu compte pour zéro : la page le signale, avec le lien pour saisir son tarif.
- DeepSeek facture moitié prix en dehors de ses heures pleines : Operia en tient compte.

## Crédit chez les fournisseurs

La même page, et *Réglages › Modèles*, affichent ce qu'il reste sur votre compte chez chaque fournisseur d'IA. Ce crédit est commun à tous les modèles du fournisseur et à tous vos business.

- **DeepSeek** et **OpenRouter** donnent leur solde : Operia le lit avec votre clé, au plus une fois toutes les cinq minutes. Chez OpenRouter, une clé ordinaire ne donne que le reste de son propre plafond, si elle en a un.
- Les **autres fournisseurs** ne le permettent pas avec une clé : saisissez le solde affiché sur leur site, Operia en retire ensuite le coût estimé de ses appels. Un appel fait en dehors d'Operia n'est donc pas compté.
- Un avertissement apparaît quand le crédit couvre moins que vos sept derniers jours.

## Rapports pour vos clients

*Exporter en PDF demande une licence Pro ou Agence, et ajouter votre marque une licence Agence : voir « Licence et offres ».*

*Rapports* résume une période en un document que vous pouvez envoyer : chiffres clés comparés à la période précédente, travail réalisé, publications et leurs résultats, emails, prospects, objectifs, prochaines étapes. Tout vient de ce qui est enregistré dans Operia : aucun modèle d'IA n'est appelé et aucun chiffre n'est inventé.

Relisez le résumé et les prochaines étapes, choisissez les sections, puis exportez en PDF. Les décisions et le coût des modèles sont masqués au départ, car ils vous concernent plus que votre client. « Actualiser les chiffres » garde les textes que vous avez modifiés. L'export utilise Edge ou Chrome, déjà installé sur votre ordinateur : le document ne passe par aucun service. Sans l'un d'eux, utilisez l'impression du navigateur.

**À votre marque.** *Rapports › Logo et couleur* ajoute le logo, le nom, la couleur et les coordonnées de votre agence ; la mention d'Operia disparaît alors du document. L'aperçu se met à jour pendant la saisie. La marque est la même pour tous les business et s'applique aussi aux rapports déjà créés, sans toucher à leurs chiffres ni à leurs textes : un PDF déjà envoyé, lui, ne change pas. En équipe, seul un administrateur peut la modifier.

- **Logo** : PNG, JPEG, WebP ou SVG, sur fond transparent ou blanc. Une grande image est réduite automatiquement.
- **Couleur** : celle du trait et des barres. Si elle est très claire, Operia la fonce dans les textes pour qu'ils restent lisibles.

## Coûts

Le *Journal d'activités* détaille chaque travail : agent, compétence, modèle, tokens, coût estimé. Pour réduire la dépense : confiez les agents au niveau « Équilibré » ou « Rapide » quand la qualité tient, préférez les modèles de mission aux plans sur mesure, et laissez désactivées les règles planifiées dont vous n'avez pas l'usage.

Chaque modèle a un seul tarif, quel que soit le niveau qui l'utilise : un niveau plus élevé coûte plus cher par exécution parce qu'il réfléchit plus longtemps, pas parce que le prix change. Chaque tarif indique sa source : **catalogue Operia** (vérifié sur la page officielle du fournisseur), **OpenRouter** (catalogue public, appliqué seulement si le nom correspond exactement, à vérifier), **saisi par vous** (jamais écrasé) ou **modèle local** (gratuit). « Tester et découvrir les modèles » met aussi les tarifs à jour ; quand un tarif saisi diffère de la référence, Operia le signale seulement. L'onglet **Comparatif des modèles** met côte à côte les tarifs, le coût d'une exécution type dans votre espace de travail et ce qui a été observé dans l'historique (coût, durée, échecs, notes).
