---
title: Connecteurs, MCP et Claude
order: 4
---
# Connecteurs, MCP et Claude

## MCP comme standard d'intégration

Operia ne développe pas un connecteur par service ni par agent. Il s'appuie sur **MCP** (Model Context Protocol), le standard ouvert par lequel un assistant accède à des outils. Un connecteur est un serveur MCP que vous ajoutez dans *Connecteurs* :

- **HTTP** pour un serveur distant, avec un en-tête d'authentification ;
- **commande locale** pour un serveur lancé sur votre machine.

Après « Tester », les outils du serveur apparaissent, chacun avec un niveau :

- **Lecture** — l'agent l'utilise directement ;
- **Action** — l'agent prépare l'appel, vous le validez, puis il s'exécute.

Seuls les outils que le serveur déclare en lecture seule sont classés « Lecture » par défaut ; vous pouvez ajuster. Vous attribuez ensuite le connecteur aux agents concernés depuis leur fiche.

## Sans connecteur : le mode manuel

Pour publier sur LinkedIn ou Reddit, aucun accès à vos comptes n'est nécessaire : l'agent prépare, vous validez, vous publiez vous-même, puis vous marquez l'action comme réalisée.

## Recherche web

- Avec **Claude**, les agents disposent de la recherche web native, sans rien configurer.
- Avec un autre fournisseur, activez le connecteur **Tavily** ou **Brave Search**.

## Utiliser Operia depuis Claude Code, Claude Desktop ou Cowork

Operia est aussi un **serveur MCP**. Tant qu'il tourne, votre assistant peut lire la mémoire du business et y contribuer :

```bash
claude mcp add --transport http operia http://localhost:4747/mcp --header "Authorization: Bearer <votre jeton>"
```

La commande complète, avec votre jeton, se copie depuis la page *Connecteurs* ou s'affiche avec `operia mcp`. Le jeton permet de lire et de préparer, jamais de valider. « Nouveau jeton » le remplace et coupe aussitôt l'accès des assistants branchés avec l'ancien.

En équipe, chacun trouve son propre jeton dans *Réglages › Mon compte* : l'assistant n'accède qu'à ses business, avec les droits de son rôle.

Outils exposés : `get_business_brief`, `search_memory`, `read_memory`, `list_tasks`, `create_task`, `save_entity`, `list_approvals`, `submit_for_approval`, `record_decision`, `list_results_to_measure`, `record_result`, `list_pipeline`, `update_prospect_stage`, `list_indicators`, `record_indicator`.

La gouvernance s'applique de la même façon : un assistant externe peut préparer et soumettre, c'est vous qui validez dans Operia.

Pour un client qui ne parle que stdio, un pont générique tel que `mcp-remote` relie les deux.
