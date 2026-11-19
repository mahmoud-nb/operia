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
| **Skills** | Des compétences réutilisables : procédure, critères de qualité, format attendu. |
| **Connecteurs** | Les services externes, dans un catalogue centralisé fondé sur MCP. |
| **Hooks** | Des automatisations déterministes : un événement déclenche une action. |
| **Mémoire** | La connaissance de l'entreprise : documents Markdown et graphe d'entités. |
| **Gouvernance** | Permissions par niveau et validation humaine des actions externes. |

## Comment circule une demande

1. Vous écrivez à l'orchestrateur : « Je veux trouver de nouveaux clients ».
2. Il lit la mémoire, puis **propose un plan** : des étapes, chacune confiée à un agent, avec la raison de ce choix.
3. Vous **validez** (ou retirez des étapes). Rien ne démarre avant.
4. Les agents travaillent l'un après l'autre ; chacun reçoit les livrables des précédents.
5. L'orchestrateur **contrôle la qualité** de chaque étape, consolide et vous remet une synthèse.
6. Ce qui doit sortir du système (publication, email…) attend dans **Validations**.

## Rechercher dans la mémoire

Tout ce que le business sait est indexé sous forme d'extraits : documents de mémoire (par titre), entités, sources analysées, livrables des missions passées et décisions. L'index se met à jour après chaque modification, et seuls les extraits modifiés sont retraités.

La recherche est **hybride** : elle combine le sens (vecteurs, ou *embeddings*) et les mots-clés (termes exacts comme les noms et les références). Les agents l'utilisent avec `memory_search`, et chaque agent reçoit automatiquement les extraits les plus utiles à sa tâche — par exemple un livrable produit trois semaines plus tôt.

Le modèle d'embedding se choisit dans *Réglages › Modèles*. Par défaut, Operia utilise le premier fournisseur disponible qui en propose un : OpenAI, Gemini, Mistral, un modèle local Ollama (`ollama pull bge-m3`), ou **Voyage AI**, le complément naturel de Claude, qui n'a pas d'API d'embeddings. Sans aucun d'eux, la recherche reste disponible mais ne trouve que des mots-clés.

## Les agents et leurs niveaux de modèle

Un agent ne désigne pas un modèle précis mais un **niveau** :

- **Raisonnement** — planification, stratégie, arbitrages.
- **Équilibré** — rédaction, analyse, recherche.
- **Rapide** — tri, extraction, tâches répétitives.

Vous décidez dans *Réglages* quel modèle sert chaque niveau. Changer de fournisseur ne demande donc de modifier aucun agent. La fiche de chaque agent indique le modèle retenu et pourquoi.

## Un outil qui s'améliore

- Vous notez les livrables ; l'orchestrateur note aussi chaque étape.
- Quand un agent obtient des résultats moyens, un conseil propose de **réviser ses instructions**.
- La révision est rédigée par l'orchestrateur, **validée par vous**, et versionnée : un clic suffit pour revenir en arrière.
- Rien ne se modifie tout seul en production.
