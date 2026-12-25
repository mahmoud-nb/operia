---
title: Connectors, MCP and Claude
order: 4
---
# Connectors, MCP and Claude

## MCP as the integration standard

Operia does not build one connector per service or per agent. It relies on **MCP** (Model Context Protocol), the open standard through which an assistant accesses tools. A connector is an MCP server you add in *Connectors*:

- **HTTP** for a remote server, with an authentication header;
- **local command** for a server started on your machine.

After "Test", the server's tools appear, each with a level:

- **Read** — the agent uses it directly;
- **Action** — the agent prepares the call, you approve it, then it runs.

Only the tools the server declares as read-only are classified as "Read" by default; you can adjust this. You then assign the connector to the relevant agents from their page.

## Without a connector: manual mode

To publish on LinkedIn or Reddit, no access to your accounts is needed: the agent prepares, you approve, you publish yourself, then you mark the action as done.

## Web search

- With **Claude**, agents have native web search, with nothing to configure.
- With another provider, enable the **Tavily** or **Brave Search** connector.

## Using Operia from Claude Code, Claude Desktop or Cowork

Operia is also an **MCP server**. While it runs, your assistant can read the business memory and contribute to it:

```bash
claude mcp add --transport http operia http://localhost:4747/mcp --header "Authorization: Bearer <your token>"
```

Copy the full command, with your token, from the *Connectors* page, or display it with `operia mcp`. The token allows reading and preparing, never approving. “New token” replaces it and immediately cuts off assistants connected with the old one.

In a team, each person finds their own token in *Settings › My account*: the assistant only reaches their businesses, with the rights of their role.

Exposed tools: `get_business_brief`, `search_memory`, `read_memory`, `list_tasks`, `create_task`, `save_entity`, `list_approvals`, `submit_for_approval`, `record_decision`, `list_results_to_measure`, `record_result`, `list_pipeline`, `update_prospect_stage`, `list_indicators`, `record_indicator`.

Governance applies in the same way: an external assistant can prepare and submit; you approve in Operia.

For a client that only speaks stdio, a generic bridge such as `mcp-remote` connects the two.
