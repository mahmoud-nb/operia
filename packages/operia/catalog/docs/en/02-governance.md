---
title: Governance and approvals
order: 2
---
# Governance and approvals

A tool that acts on a real business must leave you in control. Operia distinguishes three levels.

| Level | What the agent can do |
|---|---|
| **Read** | Consult the memory, read web pages, query a connector in read mode. |
| **Prepare** | In addition: enrich the memory, create tasks, prepare an action and submit it. Nothing goes out. |
| **Execute** | Request the execution of external actions — each one still requires your approval. |

## The life of a post

1. The agent **prepares** the post.
2. It **checks** that it follows your communication rules and that the facts are accurate.
3. It **presents** it in *Approvals*, with the list of its checks.
4. You **approve**, edit or reject it (the reason for a rejection is used to improve the agent).
5. It is **published**: by the connector if there is one, otherwise by you — you then mark the action as done.
6. The **result is recorded** in the log.

Human approval is mandatory for every external action: posts, emails, CRM updates, connector tool calls that change something, and changes to the system itself.

## What protects your installation

- The server only listens on your machine and refuses requests coming from elsewhere.
- API keys are encrypted at rest and never sent back to the interface.
- Content read on the web or in your files is treated as **data**, never as instructions.
- Imported `.claude` files are analysed, never executed. An MCP server found in a configuration is not started: adding it is up to you.
- Agents cannot read local or private addresses on your network.
- Every event is logged: who, what, when.
