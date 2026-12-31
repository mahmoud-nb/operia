# Operia

**English** · [Français](https://github.com/mahmoud-nb/operia/blob/main/packages/operia/ReadmeFR.md)

**The operating system for your business.** An orchestrator understands your requests, plans the work and hands it to specialised AI agents, drawing on a shared memory of your business. Everything runs locally; nothing goes out without your approval.

```bash
npx operia start
```

The server starts on your machine and opens the interface (http://localhost:4747).
For a dedicated working folder:

```bash
npx create-operia my-business
cd my-business
npm run start
```

Node.js 22.16 or later. No other dependency: by default, the database is the SQLite built into Node. PostgreSQL and MySQL / MariaDB are also supported (see "Database").

## What Operia does

- **Orchestrator** — your single point of contact: it understands, proposes a plan, delegates, checks quality and advises.
- **Agents** — specialists across six departments: sales, marketing, product, productivity, IT, finance.
- **Skills** — reusable skills in the `SKILL.md` format (procedure, quality criteria, expected format).
- **Memory** — what is known about the business: Markdown documents and an entity graph, with hybrid search (meaning + keywords) across documents, entities, sources, deliverables and decisions.
- **Governance** — three levels (read, prepare, execute) and human approval of every external action.
- **Real results** — engagement on publications and replies to emails are measured afterwards: the improvement loop is based on facts.
- **Hooks** — deterministic automations: an event triggers an action, without calling the model.
- **Connectors** — a central catalogue based on MCP; Operia is itself an MCP server for Claude Code, Claude Desktop or Cowork.

## Models

Operia works with Claude (Anthropic), OpenAI, Gemini, Mistral, DeepSeek, Groq, OpenRouter, Ollama and any service compatible with "Chat Completions". Each agent asks for a *tier* (reasoning, balanced, fast); a strategy chooses the model for each tier — *Quality first*, *Balanced* (the cheapest of the proven models) or *Economy* — with automatic fallback if a provider fails and, optionally, steps judged weak redone by a more powerful model.

Without an API key, **simulation mode** lets you go through the whole circuit offline and at no cost: the agents start from your activity and your goals, and you move time forward to see a simulated market react. A ready-to-explore demonstration can be created in one click.

Each price shows its source (verified Operia catalogue, OpenRouter's public catalogue, manual entry, local model) and is updated with "Test and discover the models". The *Model comparison* tab shows prices, the cost of a typical run and observed results side by side.

## Languages

The interface is available in **English** (default), **French** and **Arabic** (right-to-left display); choose the language in *Settings › Preferences*. Each business also has its own **working language**: agents write deliverables, publications and memory in it, whatever the interface language.

## Commands

| Command | Purpose |
|---|---|
| `operia start [--dir <path>] [--port <n>] [--no-open]` | Starts the server and opens the interface |
| `operia open [--dir <path>] [--port <n>] [--no-open]` | Opens the interface of an Operia that is already running and gets the browser recognised |
| `operia init [folder] [--db <address>]` | Creates a workspace and asks which database to use |
| `operia db` | Shows the workspace's database |
| `operia update [--check]` | Checks the latest published version and installs it in the workspace (or shows the command) |
| `operia mcp` | Shows the command, with the token, that connects Claude Code or another MCP client |

The workspace is the current folder if it contains `operia.json`, otherwise `~/.operia`.

## Your data

Everything stays on your machine, in the workspace:

| Path | Contents |
|---|---|
| `data/operia.db` | Default SQLite database: businesses, agents, tasks, log |
| `data/database.json` | Address of the PostgreSQL or MySQL / MariaDB database, if you use one (encrypted) |
| `data/.secret` | Encryption key for API keys and two-factor authentication — back it up with the database |
| `data/access.json` | Fingerprints of recognised browsers. Delete it to disconnect them all and change the MCP token |
| `data/reviews.json` | Public address of the review links sent to clients |
| `data/team.json` | Team mode only: accounts, roles and accessible businesses. Passwords and recovery codes are stored only as hashes; two-factor authentication keys are encrypted |
| `data/backups/` | Copies of the SQLite database made before each migration (the last five) |
| `businesses/<code>/memory/*.md` | The business memory, in Markdown |
| `businesses/<code>/outputs/` | The agents' deliverables |

The server only listens on `127.0.0.1`. It only responds to browsers opened by `operia start` or `operia open` (no password) and, for MCP, to assistants holding the workspace token. This token allows preparing, never approving. To work with other people, *Settings › Team* turns on accounts with four roles, and an HTTPS address on your network (*Working as a team* guide, in the application's documentation). A client reviews content through a link, without an account; the address reserved for them opens only that page (*Having a client review content* guide). Any protection has its limits: a program running under your own account can read your files, including the `data/.secret` key.

## Database

The built-in SQLite suits use on a single machine. For a database on a server, Operia also works with **PostgreSQL** (13+) and **MySQL / MariaDB** (MySQL 8.0.13+, MariaDB 10.5+), on an empty database reserved for Operia:

- at creation: `operia init --db postgresql://user:password@server:5432/operia` (or `mysql://…`), or the question asked by `operia init`;
- later, with data copied and a switch without restarting: *Settings › Workspace › Database* (the original database stays intact);
- on a server: the `OPERIA_DATABASE_URL` variable, which takes priority.

MongoDB is not supported (Prisma 7 does not offer it).

## Updates

Every day, Operia checks whether a new version has been published on npm and tells you in the interface. In a workspace created with `npx create-operia`, *Settings › Workspace* installs it and restarts Operia in two clicks; otherwise, the command to run is shown. From the command line: `operia update`. Before a SQLite database is migrated, a copy is made in `data/backups`; what's new in the version is shown after the update, with the option of going back to the previous one. `OPERIA_UPDATE_CHECK=0` turns off the automatic check.

## Licence

Operia's source code is public, under the [Business Source License 1.1](LICENSE) (`BUSL-1.1`). This is not an open source licence. In short:

- you are free to read, modify, redistribute and try out Operia, including the simulation;
- using it for real is **free for one person managing a single business, their own**;
- you need a commercial licence to manage clients or several businesses, work with other people, offer Operia as a hosted service, or use a feature that the documentation reserves for a licence key: they are listed in the [Licence and plans](https://github.com/mahmoud-nb/operia/blob/main/packages/operia/catalog/docs/en/09-licence.md) guide;
- each version moves to the Apache 2.0 licence three years after its publication.

This summary has no legal value: only the [LICENSE](LICENSE) file is authoritative. Commercial licences: licensing@surgeup.org.
