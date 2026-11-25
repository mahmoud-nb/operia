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
7. A few days later, you enter its **real results** in *Approvals › Results*: reactions, comments, shares and contacts for a post; reply, tone and meeting for an email. A reminder appears in the advice when the date comes, and an assistant connected through MCP can enter them for you (`record_result`).

These facts close the loop: they appear in the context of every agent ("what worked"), on each agent's page, in the advice (low reply rate, channel that performs better) and in the revision of agents' instructions, where they weigh more than ratings.

## The sales pipeline

*Sales pipeline* follows each prospect through five stages: **New → Contacted → In discussion → Customer**, or **Lost**. Facts move them forward on their own: a contact email marked as done moves the prospect to *Contacted*; a positive reply or a meeting entered in *Approvals › Results* moves it to *In discussion*. Signing a deal or giving up stays your decision: move the card, or tell the orchestrator ("Example Ltd signed"). Every change is kept with its source (you, automatic, orchestrator, external assistant).

The page shows the reply and closing rates, the conversion funnel and, for each prospect, the recommended next step (first contact, follow-up, meeting, onboarding). The advice reminds you of prospects to follow up after two weeks without news, and of qualified prospects never contacted.

Human approval is mandatory for every external action: posts, emails, CRM updates, connector tool calls that change something, and changes to the system itself.

## What protects your installation

- The server only listens on your machine and refuses requests coming from elsewhere.
- API keys are encrypted at rest and never sent back to the interface.
- Content read on the web or in your files is treated as **data**, never as instructions.
- Imported `.claude` files are analysed, never executed. An MCP server found in a configuration is not started: adding it is up to you.
- Agents cannot read local or private addresses on your network.
- Every event is logged: who, what, when.
