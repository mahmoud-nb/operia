# Operia — Business Operating System

**English** · [Français](ReadmeFR.md)

A local platform for running a business, built on a multi-agent architecture: an orchestrator, specialised agents for each department, reusable skills, a business memory, deterministic hooks, MCP connectors and governance through human approval.

The original vision is in [SPEC.md](SPEC.md) (in French). The introduction for users is in [packages/operia/README.md](packages/operia/README.md).

## Getting started

Requirements: Node.js ≥ 22.16 and pnpm.

```bash
pnpm install
```

```bash
pnpm dev
```

The interface is served at http://localhost:4747. Without an API key, the application runs in **simulation mode**: you can play through the whole circuit, with texts prepared from the activity you describe and a market that reacts as you move time forward.

Production version, as started by `npx operia start`:

```bash
pnpm build
```

```bash
pnpm start
```

## Repository layout

```
packages/
  operia/                  Application (npm package "operia")
    bin/operia.mjs         CLI: start, init, mcp
    app/                   Nuxt interface (SPA): 16 screens
    server/
      api/                 API entry point and event stream (SSE)
      routes/mcp.ts        Operia exposed as an MCP server
      core/                The core, with no dependency on the interface
        orchestrator.ts    Conversation, mission plans, execution, quality control
        runtime.ts         Agent ↔ tools loop, execution log
        gateway/           LLM gateway: Claude, OpenAI-compatible, simulation, routing, costs, prices and comparison
        memory.ts          Markdown documents, entities, relations, search, completeness
        db.ts              Prisma client, migrations applied at startup
        database.ts        Database choice (SQLite, PostgreSQL, MySQL / MariaDB), connection, migrations, copy
        transfer.ts        Changing database from the interface: test, copy, switch
        updates.ts         Updates: latest published version, installation, restart, what's new
        sqlite-adapter.ts  Prisma adapter for the SQLite built into Node
        simulation/        Business simulation: profile, texts (fr, en, ar), prospects, passing time, demonstration
        guide.ts           Next useful step, worked out from the state of the business
        governance.ts      Permission levels and approvals
        tools.ts           Internal tools of the agents
        hooks.ts           Event → action, scheduler
        advisor.ts         Deterministic advice and strategic review
        discovery.ts       Reading sources, .claude import, extraction
        onboarding.ts      Setup process, templates
        agents.ts          Registry, versions, rollback, statistics
        search.ts          Excerpt index and hybrid search (vectors + keywords)
        embeddings.ts      Embeddings: OpenAI-compatible providers, Voyage AI, local fallback
        mcp/               MCP client (connectors) and MCP server
        api/               REST routes by domain
    catalog/               Bundled content, editable without touching the code
      agents/*.md          Agent files (frontmatter + instructions)
      skills/*/SKILL.md    Skills
      templates/*.json     Business templates
      workflows.json       Standard mission plans
      hooks.json           Default hooks
      connectors.json      Connector catalogue
      providers.json       LLM providers, models, prices
      docs/<language>/*.md Guides of the built-in documentation (en, fr, ar)
      locales/<language>/  Translations of agents and skills (title, role, description…)
    prisma/                SQL schema and migrations
    scripts/               Build and migration tools
  create-operia/           `npx create-operia`: creates a workspace
site/                      Presentation site and documentation (Astro), see site/README.md
scripts/                   Preparing a release and trying out the npm package
```

## Extending

- **An agent**: add `catalog/agents/<name>.md` (frontmatter: `name`, `title`, `department`, `tier`, `skills`, `tools`, `permission`, `criteria`), or create it in *Agent team*.
- **A skill**: add `catalog/skills/<name>/SKILL.md`. The format is the one used by Claude Code skills.
- **A business template**: add `catalog/templates/<id>.json` (agents, skills, indicators, workflows, suggestion keywords).
- **A workflow**: add an entry to `catalog/workflows.json` (steps, agent and skill for each step, `{{name}}` parameters).
- **An OpenAI-compatible LLM provider**: add an entry to `catalog/providers.json`.

## Translations

- **Interface**: `app/i18n/<language>/*.ts` (English = reference). **Server messages**: `server/core/i18n/<language>.ts`.
- **Catalogue**: the English version is authoritative (`catalog/agents`, `catalog/skills`). Translations live in `catalog/locales/<language>/agents/<name>.md` and `catalog/locales/<language>/skills/<name>.md`: their frontmatter replaces the title, role, description and criteria; a non-empty body replaces the instructions. In JSON files, a translated text is written `{ "en": "…", "fr": "…", "ar": "…" }`.
- Prompts sent to the models stay in English; the language of deliverables is set by the working language of the business.
- `pnpm --filter operia i18n:check` checks that every key in use exists in all three languages, with the same parameters.

## Database

After a change to `prisma/schema.prisma`:

```bash
pnpm --filter operia db:migration migration_name
```

The SQL migration is written for each database — `prisma/migrations/` (SQLite), `prisma/migrations-postgresql/` and `prisma/migrations-mysql/` — and applied at the next startup. For PostgreSQL and MySQL, the difference is computed without a server, against the copy of the schema saved at the previous migration (`prisma/snapshot.prisma`). A hand-written migration (data conversion) must be provided for each database.

The engine is the SQLite built into Node (`node:sqlite`), connected to Prisma by a small in-house adapter (`server/core/sqlite-adapter.ts`). This is a deliberate choice: the published package has **no dependencies**, so there is no binary to download and no install script, which is what lets `npx operia` work everywhere. The native drivers we tried were ruled out for this reason (`better-sqlite3` requires an install script, `libsql` does not support the development server's hot reload).

PostgreSQL and MySQL / MariaDB use Prisma's official adapters (`@prisma/adapter-pg`, `@prisma/adapter-mariadb`), written in pure JavaScript and bundled in the build. `pnpm generate` produces one client per database from the same schema (`scripts/prisma-variants.mjs`: `LONGTEXT` for long texts on MySQL); the application code only sees one client type. To test on a real server: `BASE=… TARGET_URL=postgresql://… node tests/database.mjs` (copy, switch and return), or run the suites with `OPERIA_DATABASE_URL`.

## Checking

```bash
pnpm check              # types and translations
pnpm build && pnpm test # end-to-end scenarios on the built server
```

`pnpm test` (`packages/operia/tests/run.mjs`) starts the built server in a temporary workspace, with a fake provider and a fake npm registry, runs the scenarios, then cleans up: nothing touches your data or your keys (`*_API_KEY` variables are set aside). Variants: `node packages/operia/tests/run.mjs e2e extras` (selected suites), `--db postgresql://…` (empty database on a server), `e2e database --target mysql://…` (SQLite copy → another database, switch and return), `--keep` (keeps the workspace).

Continuous integration (`.github/workflows/ci.yml`) runs the same thing on every push to `main` and every pull request: types and translations; scenarios on Ubuntu (Node 22.16 and 24) and Windows; scenarios and data transfer on PostgreSQL, MariaDB and MySQL.

To run a test instance alongside the development server without touching your data: `OPERIA_HOME=<test folder> OPERIA_BUILD_DIR=<build folder> NUXT_IGNORE_LOCK=1 pnpm --filter operia exec nuxt dev --port 4810`. The team address and the client address only respond with the built version: in development, Vite refuses any name other than `localhost`.

The scenarios can also be run one at a time from `packages/operia`, against a test server that is already running (`BASE=http://127.0.0.1:4810/api OPERIA_TEST_HOME=<workspace of that server> node tests/e2e.mjs`). They run in simulation mode: no external calls, no cost. They create test businesses.

| Script | What it covers |
|---|---|
| `node tests/access.mjs` | Local access: refusal without a session or token, single-use opening link, MCP token without the right to approve, other sites and addresses, signing out, `operia open` and `operia mcp` |
| `node tests/reviews.mjs` | Client review: links and codes, what the client sees and does not see, replies and new versions, address that opens only this page, withdrawn or expired link |
| `node tests/team.mjs` | Team mode: activation, invitations, every route refused to roles that are too restricted, isolation between clients, log with names, personal tokens, HTTPS address, return to solo |
| `node tests/two-factor.mjs` | Two-factor authentication: activation, two-step sign-in, single-use code, recovery codes, limited attempts, password link, requirement for the whole team, lost phone |
| `node tests/e2e.mjs` | Creating a business, reading a folder, extraction, questions, activation, conversation, plan, mission with 4 agents, approving a publication, advice, log |
| `node tests/extras.mjs` | Workflows, revising an agent with versioning and rollback, action plan task, custom rule (hook), graph, MCP client, deletion, languages (content installed in French and Arabic, interface language, server messages), memory index and search |
| `node tests/fake-llm.mjs` then `node tests/feedback.mjs` | Feedback loop: partial results and generated contacts, requested correction and new versions, feedback left pending if the agent fails, prospecting agents suggested from the goal |
| `node tests/simulation.mjs` | Business simulation: user goals, mission, approvals, passing time, trends, guide, deleting simulated data, demonstration in three languages, menu counters, history titles |
| `node tests/fake-llm.mjs` then `node tests/clients.mjs` | Client follow-up: monthly budget (alert, stop, mission paused then resumed, models without a price), activity report (sections, escaped and preserved texts, agency branding, PDF export with Edge or Chrome) |
| `node tests/fake-llm.mjs` then `node tests/routines.mjs` | Routines: occurrences, full sequence, pause, stop, single catch-up, routine for all businesses or a selection, natural-language request, deletion |
| `node tests/migration.mjs` | Updating a populated database, without a server: no data lost, table recreated, failed migration rolled back |
| `node tests/updates.mjs` | Updates: fake npm registry, new version, Node too old, deprecated version, registry unavailable, installing a fake package in a workspace |
| `node tests/database.mjs` | Changing database: connection errors, SQLite copy → target database, switch, writing, return to SQLite |
| `node tests/fake-llm.mjs` then `node tests/adapters.mjs` | Claude and OpenAI-compatible adapters against a fake local provider: tool loop, tokens, cost, errors, embeddings and search by meaning, automatic prices and comparison (server started with `OPERIA_PRICES_URL=http://127.0.0.1:4799/api/v1/models`, script with `FAKE_PRICES=1`) |

## Publishing a version

`operia` and `create-operia` are published to npm together, with the same number, when a `vX.Y.Z` tag is pushed (`.github/workflows/publish.yml`). From `main`, with everything committed:

```bash
node scripts/release.mjs 0.2.0
```

The command updates the three `package.json` files, commits and creates the tag, without pushing anything; it then prints the command that starts the publication. GitHub Actions checks the tag, runs the scenarios again, installs the package as a user would, publishes to npm, then creates the release on GitHub. A number such as `0.2.0-beta.1` goes out under the `next` tag. A version published on npm cannot be replaced.

**Before the first version:**

1. Review the third-party package notices. `pnpm build` writes them to `packages/operia/THIRD-PARTY-NOTICES.txt`, shipped with the npm package: name, version, licence, repository and licence text of each bundled package. If the build reports a text it cannot find, add it to `packages/operia/scripts/licences/`; without that text, or without the file, the workflow refuses to publish.
2. Push the `v0.1.0` tag. The workflow builds and tries out the packages, then stops: npm only lets you authorise a workflow for a package that already exists.
3. Download the two built files and publish them by hand:

   ```bash
   gh run download --name paquets --dir paquets
   npm publish ./paquets/operia-0.1.0.tgz --access public
   npm publish ./paquets/create-operia-0.1.0.tgz --access public
   ```

4. On npmjs.com, in the settings of **each** of the two packages, add a GitHub Actions "Trusted Publisher": repository `mahmoud-nb/operia`, workflow `publish.yml`, environment `npm`, action `npm publish` allowed. It expires if it is not used within two days: add it just before the next version.
5. Run the workflow again: it sees that the version is online and creates the release on GitHub.

## Site

Every push to `main` checks and builds `site/`, then puts it online on GitHub Pages (`.github/workflows/pages.yml`). Until Pages is enabled (*Settings › Pages › Source: GitHub Actions*), the site is only built.

## Renaming the product

The name is defined in a few places: `BRAND` in `packages/operia/server/core/paths.ts`, the `name` field and the `bin` key of the two `package.json` files, and the name of the `bin/operia.mjs` file.

## Licence

Operia's source code is public, under the [Business Source License 1.1](LICENSE) (`BUSL-1.1`). This is not an open source licence. In short:

- you are free to read, modify, redistribute and try out Operia, including the simulation;
- using it for real is **free for one person managing a single business, their own**;
- you need a commercial licence to manage clients or several businesses, work with other people, offer Operia as a hosted service, or use a feature that the documentation reserves for a licence key: they are listed in the [Licence and plans](packages/operia/catalog/docs/en/09-licence.md) guide;
- each version moves to the Apache 2.0 licence three years after its publication.

This summary has no legal value: only the [LICENSE](LICENSE) file is authoritative. Commercial licences: licensing@surgeup.org.
