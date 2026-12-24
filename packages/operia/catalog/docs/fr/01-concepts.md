---
title: Les piliers d'Operia
order: 1
---
# Les piliers d'Operia

Operia est le système d'exploitation de votre activité : un orchestrateur qui comprend vos demandes, planifie le travail et le confie à des agents spécialisés, à partir d'une mémoire commune de votre entreprise.

| Pilier | Rôle |
|---|---|
| **Orchestrateur** | Comprendre · Planifier · Déléguer · Contrôler · Apprendre. Votre seul interlocuteur. |
| **Agents** | Des spécialistes par métier, regroupés en six départements. |
| **Compétences** | Des savoir-faire réutilisables (« skills ») : procédure, critères de qualité, format attendu. |
| **Connecteurs** | Les services externes, dans un catalogue centralisé fondé sur MCP. |
| **Routines** | Des enchaînements d'étapes qui reviennent, chaque semaine ou chaque mois, pour un business ou pour tous. |
| **Règles** | Des automatisations sans IA (« hooks ») : un événement déclenche une action. |
| **Mémoire** | La connaissance de l'entreprise : documents Markdown et graphe d'entités. |
| **Gouvernance** | Permissions par niveau et validation humaine des actions externes. |

## Comment circule une demande

1. Vous écrivez à l'orchestrateur : « Je veux trouver de nouveaux clients ».
2. Il lit la mémoire, puis **propose un plan** : des étapes, chacune confiée à un agent, avec la raison de ce choix.
3. Vous **validez** (ou retirez des étapes). Rien ne démarre avant.
4. Les agents travaillent l'un après l'autre ; chacun reçoit les livrables des précédents.
5. L'orchestrateur **contrôle la qualité** de chaque étape, consolide et vous remet une synthèse.
6. Ce qui doit sortir du système (publication, email…) attend dans **Valider et publier**.

## Où trouver quoi

| Vous voulez… | Ouvrez |
|---|---|
| Voir où en est votre activité, suivre vos objectifs | **Tableau de bord** |
| Confier un travail, poser une question | **Orchestrateur** |
| Relire, valider, publier, noter les résultats | **Valider et publier** |
| Savoir quoi faire maintenant et ensuite | **Plan d'action** |
| Découvrir une opportunité ou un point à corriger | **Conseils** |
| Suivre et relancer vos prospects | **Pipeline commercial** |
| Corriger ce qu'Operia sait de vous : offre, prix, concurrents | **Mon entreprise** |
| Régler les agents et ce qui les relie à vos outils | **Équipe d'agents**, **Automatisations**, **Connecteurs** |
| Montrer à un client ce qui a été fait, exporter un PDF | **Rapports** |
| Faire revenir un travail chaque semaine ou chaque mois | **Automatisations** › Routines |
| Suivre les missions, retrouver un travail terminé, voir une erreur | **Centre d'activité** |
| Savoir qui a fait quoi et à quel coût, fixer un budget, consigner une décision | **Journal d'activités** |
| Choisir la langue, les modèles d'IA et leurs clés | **Réglages**, en bas du menu |

- Un **nombre bleu** compte ce qui attend une réponse de votre part. Leur somme est le nombre du bouton **À faire**.
- Un **nombre gris** compte ce que vous pouvez regarder quand vous voulez : tâches ouvertes et conseils.
- La **recherche** (Ctrl K, ou ⌘ K sur Mac) comprend les mots courants : « prix », « publier », « résultats », « budget »…
- Le bouton **Aide** explique la page ouverte et mène à cette documentation, aussi ouverte par l'icône de livre à côté de la recherche.

## Rechercher dans la mémoire

Tout ce que le business sait est indexé sous forme d'extraits : documents de mémoire (par titre), entités, sources analysées, livrables des missions passées et décisions. L'index se met à jour après chaque modification, et seuls les extraits modifiés sont retraités.

La recherche est **hybride** : elle combine le sens (vecteurs, ou *embeddings*) et les mots-clés (termes exacts comme les noms et les références). Les agents l'utilisent avec `memory_search`, et chaque agent reçoit automatiquement les extraits les plus utiles à sa tâche — par exemple un livrable produit trois semaines plus tôt.

Le modèle d'embedding se choisit dans *Réglages › Modèles*. Par défaut, Operia utilise le premier fournisseur disponible qui en propose un : OpenAI, Gemini, Mistral, un modèle local Ollama (`ollama pull bge-m3`), ou **Voyage AI**, le complément naturel de Claude, qui n'a pas d'API d'embeddings. Sans aucun d'eux, la recherche reste disponible mais ne trouve que des mots-clés.

## Les agents et leurs niveaux de modèle

Un agent ne désigne pas un modèle précis mais un **niveau** :

- **Raisonnement** — planification, stratégie, arbitrages.
- **Équilibré** — rédaction, analyse, recherche.
- **Rapide** — tri, extraction, tâches répétitives.

Dans *Réglages › Modèles*, vous choisissez comment Operia sélectionne le modèle de chaque niveau :

- **Qualité d'abord** — le meilleur modèle du niveau, quel que soit son prix.
- **Équilibrée** (recommandée) — le modèle le moins cher parmi ceux qui ont fait leurs preuves : bonnes notes de votre part et de l'orchestrateur, peu d'échecs. Un nouveau modèle est jugé sur ses premiers résultats.
- **Économie** — les modèles gratuits et locaux d'abord, puis les moins chers.

Vous pouvez toujours épingler un modèle sur un niveau, ou l'imposer à un agent. Deux options fiabilisent le travail : le **repli automatique** (si un fournisseur échoue, le modèle suivant reprend l'exécution) et la **reprise des étapes faibles** (une étape de mission mal notée par l'orchestrateur est refaite une fois avec un modèle plus puissant). Chaque exécution indique quel modèle a travaillé et pourquoi ; les conseils signalent les économies possibles et les fournisseurs instables.

**Les résultats réels** comptent aussi (option activée par défaut). Chaque publication, email ou page web est comparé à votre propre moyenne pour le même type de contenu et le même canal : un modèle dont les contenus obtiennent nettement plus de réponses, de contacts, d'engagement ou de clics est préféré (en *Équilibrée*, jusqu'à trois fois le coût du moins cher), et un modèle nettement en dessous passe après les autres. Operia ne conclut qu'après au moins 10 résultats comparables, avec un écart d'au moins 20 % statistiquement probable. Un contact généré compte toujours comme un succès, un chiffre non relevé n'est pas un échec, et les résultats de la simulation sont ignorés. D'ici là, les résultats sont affichés « en cours de mesure » et ne changent rien. La raison de chaque choix le dit, et les conseils vous préviennent quand un meilleur modèle n'est pas utilisé ou qu'un modèle épinglé fait moins bien.

## Objectifs et indicateurs

L’accueil suit les objectifs et les indicateurs du business **sans mise à jour manuelle** pour tout ce qu'Operia voit lui-même : clients gagnés, prospects trouvés, qualifiés ou contactés, rendez-vous, emails envoyés, publications, taux de réponse aux emails, engagement par publication, taux de signature. Ces mesures viennent du suivi des prospects et des résultats que vous saisissez.

- Un **indicateur** est soit mesuré automatiquement (sur les 7, 30 ou 90 derniers jours, comparé à la période précédente), soit **saisi** : chiffre d'affaires, MRR, panier moyen… Vous le saisissez sur le *Tableau de bord*, le donnez à l'orchestrateur dans la conversation (« CA de novembre : 12 400 € »), ou laissez un assistant connecté par MCP l'enregistrer.
- Un **objectif** est relié à une mesure ou à un indicateur, avec une cible chiffrée et une échéance. Operia propose le lien d'après le libellé de l'objectif ; vous le confirmez ou le changez. La progression se met à jour seule, un repère montre le rythme attendu, et les conseils vous préviennent quand un objectif prend du retard, avec l'action qui l'alimente (recherche de prospects, semaine de contenu, pipeline).
- Quand un objectif est atteint, l'événement `goal.achieved` peut déclencher une automatisation.

## Un outil qui s'améliore

- Vous notez les livrables ; l'orchestrateur note aussi chaque étape.
- Quand un agent obtient des résultats moyens, un conseil propose de **réviser ses instructions**.
- La révision est rédigée par l'orchestrateur, **validée par vous**, et versionnée : un clic suffit pour revenir en arrière.
- Rien ne se modifie tout seul en production.
