---
title: Install Operia
---
# Install Operia

You need **Node.js 22.16 or later**, and nothing else: the database is already included.

## Start Operia

```bash
npx operia start
```

The server starts on your machine and opens the interface in your browser, at `http://localhost:4747`. Your browser is recognised automatically: there is no account and no password.

Your data is stored in the `.operia` folder of your user account.

## Choose the working folder

To keep the data in a specific folder, create a dedicated workspace:

```bash
npx create-operia my-business
cd my-business
npm run start
```

This is also the easiest installation to update: a button in *Settings › Workspace* installs the new version, then restarts Operia.

## First steps

1. **Try the demo.** When you create a business, one click sets up a fictional shop with a month of activity. No key is needed.
2. **Describe your activity.** The set-up has six steps and reads your sources first: website, folder, notes. See [Start a business](/en/docs/getting-started/).
3. **Connect an AI model** when you want to work for real, in *Settings › Models & API keys*.

## Choose an AI model

Without a key, Operia runs in **simulation**: nothing is sent, nothing is billed, and the prospects are made up. For real work, you need a provider:

| Need | Option |
|---|---|
| Keep the text on your machine | **Ollama**, with a powerful enough computer |
| Start on a small budget | **DeepSeek**, or a low-cost model through **OpenRouter** |
| Get web search without adding anything | **Claude** |
| Use an account you already have | **OpenAI**, **Gemini**, **Mistral**, **Groq**, or any service compatible with “Chat Completions” |

With a provider other than Claude, turn on the Tavily or Brave Search connector so that the agents can search the web.

The key is encrypted on your disk and never displayed again. Operia estimates the cost of each piece of work, and you can set a monthly budget for each business.

## Use an existing database

SQLite suits a single machine. For a database on a server, give its address when you create the workspace:

```bash
operia init my-business --db postgresql://user:password@server:5432/operia
```

PostgreSQL 13, MySQL 8.0.13, MariaDB 10.5 or later are supported. The database must be empty and used only by Operia. You can also switch later, and your data is copied across: see [Your data](/en/docs/your-data/).

## If something gets in the way

- **Operia asks for Node.js 22.16 or later**: check your version with `node --version`, then update Node.js.
- **Port 4747 is in use**: Operia takes the next free port and shows the address. You can also choose one with `--port`.
- **The browser is not recognised**: run `operia open` while Operia is running. A single-use link opens the interface.
