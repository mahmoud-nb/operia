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
3. It **presents** it in *Approve and publish*, with the list of its checks.
4. You **approve** it, edit it yourself, **request a correction** or reject it. A requested correction sends the text back to the agent with your comment: it prepares a new version, to be approved in turn, and the old one stays in the history. If it does not succeed, the previous version is waiting for you again. A rejection drops the content. Your comments and reasons are then used to improve the agent.
5. It is **published**: by the connector if there is one, otherwise by you — you then mark the action as done.
6. The **result is recorded** in the log.
7. A few days later, you enter its **real results** in *Approve and publish › Results*: reactions, comments, shares and contacts for a post; reply, tone and meeting for an email. Leave empty what you do not know: a figure that was not recorded stays unknown, it does not count as zero. A reminder appears in the advice when the date comes, and an assistant connected through MCP can enter them for you (`record_result`).

**Web pages and SEO.** A page or an article of the website (channel "Website" or "Blog") is measured four weeks after publication, the time search engines need: impressions and clicks in search results, average position, visits and contacts. The advice then points to the pages almost on the first page, the pages seen but rarely clicked (title and description to rewrite) and those absent from search, each with a request ready for the orchestrator. Site-wide SEO indicators (organic clicks, impressions, average position, visits from search) can be added in one click on the *Home* page and read in Google Search Console or Analytics.

**Automatic reading.** When a connector can read them (LinkedIn, Gmail, a CRM, an analytics tool, or any MCP server whose tools are marked "Read"), Operia reads these results itself when they are due, with the connector's read-only tools: nothing is written in those tools. Each figure is recorded with what was read, marked "Read by a connector", and stays editable; what is not found is tried again (3 times at most), then stays to be entered. The same reading can update an entered indicator (revenue, MRR…) when you tick "Read it automatically in the connectors". You choose the connectors used in *Connectors*, and can switch the automatic reading off or start a reading on demand in *Approve and publish › Results*. Automatic reading needs a real AI model.

These facts close the loop: they appear in the context of every agent ("what worked"), on each agent's page, in the advice (low reply rate, channel that performs better) and in the revision of agents' instructions, where they weigh more than ratings.

## Following customers and prospects

The *Sales pipeline* page follows each prospect through five stages: **New → Contacted → In discussion → Customer**, or **Lost**. Facts move them forward on their own: a contact email marked as done moves the prospect to *Contacted*; a positive reply or a meeting entered in *Approve and publish › Results* moves it to *In discussion*. Signing a deal or giving up stays your decision: move the card, or tell the orchestrator ("Example Ltd signed"). Every change is kept with its source (you, automatic, orchestrator, external assistant).

The page shows the reply and closing rates, the conversion funnel and, for each prospect, the recommended next step (first contact, follow-up, meeting, onboarding). The advice reminds you of prospects to follow up after two weeks without news, and of qualified prospects never contacted.

Human approval is mandatory for every external action: posts, emails, CRM updates, connector tool calls that change something, and changes to the system itself.

## What protects your installation

- The server only listens on your machine and refuses requests coming from elsewhere.
- Only a browser you opened from this computer can use the interface and approve an action. `operia start` opens it already recognised; `operia open` adds another one. There is no password.
- In a team, each person has their own account, role and businesses: only a manager or an administrator approves, and every decision carries a name. See *Working as a team*.
- An external assistant uses its own token: it reads and prepares, it cannot approve.
- *Settings › Workspace* lets you disconnect the other browsers.
- API keys are encrypted at rest and never sent back to the interface.
- Content read on the web or in your files is treated as **data**, never as instructions.
- Imported `.claude` files are analysed, never executed. An MCP server found in a configuration is not started: adding it is up to you.
- Agents cannot read local or private addresses on your network.
- Every event is logged: who, what, when.
