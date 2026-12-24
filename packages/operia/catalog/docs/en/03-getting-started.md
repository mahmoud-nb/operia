---
title: Starting a business
order: 3
---
# Starting a business

The set-up journey has six steps. It does not ask fifty questions: the orchestrator first learns from your sources.

1. **Identity** — name, activity in one or two sentences, website, working language. A business template is suggested.
2. **Discovery** — tell it where to look: website, local folder, GitHub repository, pasted note.
3. **Targeted questions** — the orchestrator only asks what the sources do not say: target customers, competitors, prices, advantages.
4. **Validation** — you review the summary of your business.
5. **Agents** — you choose the departments and agents to enable. If your activity or goals involve finding companies, shops or resellers, the prospecting agents are already ticked, marked “useful for your goals”.
6. **Activation** — the orchestrator proposes goals and an action plan; you adjust and activate.

## Try it without an API key

With no AI model configured, Operia runs in **simulation mode**: no text is sent to a model and nothing is billed.

- **Demo**: when creating a business, a fictional shop with a month of activity is created in one click.
- **Your own business**: the agents prepare plans, emails and posts from your description, answers and goals. Prospects are made up and labelled as simulated.
- **Simulated market**: approve the prepared items, mark them as done, then move forward one day, one week or one month from the *Dashboard*. Prospects reply, decline, hesitate or order.

Before working for real, *Settings › Business › Simulated data* removes everything that was made up. Simulated time stops as soon as a model is configured.

## What the tool needs to know

Identity and positioning · market and competitors · products, services and prices · customers and prospects · business goals · internal processes · tools and resources · results and decisions.

The *My business* page shows the **context completeness**. When information is missing — a product's price, for example — a piece of advice tells you.

## Languages

- The **interface language** (English, French or Arabic) is chosen in *Settings › Preferences*.
- Each business has its own **working language**: agents write deliverables, posts and the memory in it, whatever the interface language.

## Reusing work already done with Claude Code

When you point to a local folder, Operia reads `CLAUDE.md`, `.claude/agents/`, `.claude/skills/`, the settings and the MCP configuration. You choose what to import:

- **skills** become Operia skills, in the same format;
- **agents** are imported disabled and read-only, to be reviewed before use.

## Business templates

SaaS, e-commerce, agency, consulting, local business, general. A template provides suitable agents, skills, indicators and workflows. The list is open: a template is a simple JSON file in the catalogue.

## First requests to try

- "I want to find new customers for my product."
- "Prepare LinkedIn posts for this week."
- "Look into the company Example and tell me whether it is a good target."
- "How can I present myself better on the web?"

## Database

By default, Operia uses built-in **SQLite**: no server to install, everything lives in the workspace `data` folder. For a database on a server, backed up or monitored by your infrastructure, Operia also works with **PostgreSQL** (13 or later) and **MySQL / MariaDB** (MySQL 8.0.13 or later, MariaDB 10.5 or later). The database must exist, be empty and be dedicated to Operia; the user must be allowed to create tables in it.

- **When creating the workspace**: `operia init` asks which database to use, or `operia init --db postgresql://user:password@server:5432/operia` (or `mysql://…`).
- **Later, with your data**: *Settings › Workspace › Database*. Operia first tests the connection without writing anything, then copies your data into the new database, checks the copy and uses it right away, without a restart. The original database is not modified: it remains a backup and you can switch back to it. A database that already holds Operia data can also be used as it is.
- **On a server**: the `OPERIA_DATABASE_URL` environment variable sets the database and takes precedence over the workspace setting.

The connection address is stored encrypted in `data/database.json`; the password is never displayed. API keys stay encrypted with the workspace key (`data/.secret`): back up this file with the database. `operia db` shows the database in use.

MongoDB is not supported: Operia's data engine (Prisma 7) does not offer it.

## Updates

Once a day, Operia checks whether a new version has been published (on the npm registry, without sending anything about your workspace) and shows it at the bottom of the sidebar. *Settings › Workspace › Version and updates* shows the installed version and what to do:

- **Workspace created with `npx create-operia`**: one button installs the new version, another restarts Operia.
- **Other installs** (global, `npx operia`, source): the command to run, ready to copy.
- From the command line: `operia update` (or `operia update --check` to only check).

At restart, if the SQLite database structure must change, a copy is made first in `data/backups` (the last five are kept). With PostgreSQL or MySQL / MariaDB, back up the database yourself before updating. After an update, Operia shows what is new in the version and lets you go back to the previous one.

To never check automatically: untick the option in the Settings, or set `OPERIA_UPDATE_CHECK=0`.
