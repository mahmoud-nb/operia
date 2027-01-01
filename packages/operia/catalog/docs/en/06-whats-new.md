---
title: What's new
order: 6
---
# What's new

What changes from one version to the next. After an update, *Settings › Workspace* shows what is new in the installed version.

## 0.2.0

**A licence for several clients or a team.**
- For one person and a single business, Operia is still free, with all its agents. Simulation is still complete.
- A licence key, installed in *Settings › Licence*, adds businesses, accounts and the Pro or Agency features: results read by connectors, budget per client, PDF reports, shared routines, team, client review and reports with your own branding. The *Licence and plans* guide lists them.
- **If you are coming from version 0.1.0**: these features were open to everyone there, and now require a licence. What you had set up is kept: a budget you set still applies, and a link already sent to a client stays open.
- Without a licence, all your data stays available. If you have several businesses, you choose the one your agents work for; if you have several accounts, the owner's keeps its rights and the others become read only.

**The command line in English.** `operia` and `create-operia` now show their messages in English. The interface keeps its three languages.

## 0.1.0

First version: orchestrator, agents and skills, memory, governance and approvals, multi-provider gateway, MCP connectors, Business Advisor, onboarding.

**Following each client.**
- *Budget per client*: a monthly limit for each business, a warning before it is reached, then the agents of that business stop. Missions in progress pause and resume without losing anything.
- *Provider credit*: the balance of your DeepSeek or OpenRouter account, read directly; for the others, an estimate based on the amount you enter.
- *Reports*: the activity of a period in a document to review, adapt and export to PDF. With your agency's logo, name and colour if you wish.
- *Routines*: steps that follow one another every day, week or month (research, emails, posts, reading the results, report), for one business, a selection or all of them. Five templates ready to use.
- A database update cannot erase the data linked to a table it changes.

**Working as a team, if you need to.**
- On your own, you need no account and no password. Team mode is turned on in *Settings › Team*.
- Four roles (viewer, contributor, manager, administrator) and access business by business: a member only sees the ones you give them.
- Every approval, rejection and action carries the person's name.
- Each person has their own token to connect their assistant.
- An internal HTTPS address opens Operia from the other computers of the company.
- *Two-factor authentication*: a code from the phone on top of the password, with recovery codes. An administrator can require it from the whole team.

**Having your clients review content.**
- A link is enough: the client reads the posts and emails you choose, without an account, then accepts them or asks for a change. The decision stays yours.
- The exact text they accepted is kept, and Operia points out any later edit.
- An address reserved for clients only opens this page. The guide *Having a client review content* explains how to set it up.
- An edited text can be saved without being approved right away.

**Protected access, without a password.**
- Operia only answers browsers opened from your computer. `operia start` opens yours already recognised; `operia open` adds another one.
- Assistants connected through MCP need a token: copy the command from the *Connectors* page. They prepare, only you approve.

**A simple menu.**
- Two groups: *Steering* for everyday use, *Business* for the company, its agents and its tools. *Settings* is at the bottom of the menu, next to the version, and an icon next to the search opens the documentation.
- The *Activity centre* follows missions, runs, errors and events; the *Activity log* keeps costs and decisions. The organisation chart is in *Agent team*.
- The menu collapses to its icons to leave more room for the page, and each connector has its own icon.
- The numbers in the menu match the *To do* button: blue for what is waiting for your answer, grey for what you can look at whenever you like.
- Search understands everyday words: “price”, “publish”, “results”, “budget”…
- The price of an offer, a product or a service is read and changed in a simple box, in *My business*.

**Languages.** Interface in English, French and Arabic (right to left); each business keeps its own working language.

**Memory and models.**
- Search by meaning across the whole memory (documents, entities, sources, deliverables, decisions), used automatically by the agents.
- Model choice by strategy (*Quality first*, *Balanced*, *Economy*), with automatic fallback when a provider fails and redo of steps judged weak.
- Verified prices and a model comparison; real results count when choosing a model.

**Real results.**
- Post engagement, email replies and page visibility (SEO) are measured afterwards, by hand or through connectors.
- A figure that was not recorded stays unknown instead of counting as zero, and a generated contact counts as a success.
- Sales pipeline: prospect stages, conversion, guided actions.
- Goals and indicators measured automatically from facts.

**Guided management.**
- The dashboard always shows the next useful step and opens it in one click.
- Week-by-week activity and the path from prospect to customer, based on recorded facts.
- Approvals handled one after another; approved items marked as done one by one or all together.
- “Request a correction”: the agent prepares a new version from your comment, and the previous versions stay in the history.
- Prospecting agents suggested from the start when your goals call for them.

**Business simulation.** Without an API key, the agents work from your activity, offers and goals; you move time forward and the simulated market reacts. A ready-to-explore demo is created in one click.

**Automation.** Visual workflow editor: create, edit, duplicate, hide; draft written by the orchestrator from a description; pause for your approval between two steps and conditional steps.

**Installation.**
- Choice of database: built-in SQLite, PostgreSQL or MySQL / MariaDB, with data copy from the Settings.
- Updates handled by the application: latest version check, one-click install in a workspace, restart, database copy before migration and return to the previous version.
