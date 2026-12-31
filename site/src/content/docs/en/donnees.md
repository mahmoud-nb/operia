---
title: Your data
---
# Your data

Everything is kept in your workspace, on your machine. You can copy it, back it up or delete it like any other folder.

## What is where

| Path | Contents |
|---|---|
| `data/operia.db` | SQLite database: businesses, agents, tasks, log. |
| `data/database.json` | Address of your PostgreSQL, MySQL or MariaDB database, encrypted. |
| `data/.secret` | Key that encrypts your API keys and two-factor authentication. |
| `data/access.json` | Fingerprints of the recognised browsers. |
| `data/license.json` | Your licence, if you have one, and the businesses it covers. |
| `data/backups/` | Copies of the SQLite database made before an update changes its structure (the last five). |
| `businesses/<code>/memory/*.md` | The company’s memory, in Markdown. |
| `businesses/<code>/outputs/` | What the agents deliver. |

## What leaves your machine

- **The context of a task** goes to the AI provider you have set up. With a local model such as Ollama, it stays on your computer.
- **The searches and pages read** by the agents go over the web, as in a browser.
- **The connectors** you add talk to their own services. A tool that changes something waits for your approval.
- **A daily check** asks the npm registry whether there is a new version, without sending anything about your workspace. You can turn it off.

## Back up

Copy the whole workspace folder while Operia is stopped. Always keep `data/.secret` **with** the database: without this file, the saved API keys cannot be read.

With PostgreSQL, MySQL or MariaDB, back up the database with your usual tools before each Operia update.

## Change database

In *Settings › Workspace › Database*, Operia tests the connection without writing anything, copies your data, checks the copy, then switches over without a restart. The original database is left untouched and you can go back to it.

## What this protection does not cover

The server only listens on your machine and only answers the browsers you have opened. A program running under your own account can still read your files, including `data/.secret`. So protect your session as you would for your other work documents.
