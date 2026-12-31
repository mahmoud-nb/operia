---
title: Command line
---
# Command line

With `npx`, put it in front of each command: `npx operia start`. In a workspace created by `create-operia`, `npm run start` is enough.

## operia start

Starts the server and opens the interface.

| Option | Effect |
|---|---|
| `--dir <path>` | Workspace to use. Default: the current folder if it contains `operia.json`, otherwise `~/.operia`. |
| `--port <n>` | Preferred port. Default: 4747, or the next free port. |
| `--no-open` | Does not open the browser and prints the opening link, valid for five minutes and only once. |
| `--db <address>` | Database to use instead of SQLite. |

## operia open

Opens the interface of an Operia that is already running and has this browser recognised. No password is asked for. Accepts `--dir`, `--port` and `--no-open`.

## operia init

```bash
operia init my-business
```

Creates a workspace in the given folder and asks which database to use. With `--db`, the question is skipped.

## operia db

Shows which database the workspace uses. The password is never displayed.

## operia update

Checks the latest published version and installs it if the workspace was created by `create-operia`. Otherwise, it prints the command to run. `--check` only checks.

## operia mcp

Prints the command, with your token, that connects Claude Code or another MCP client. See [Connectors, MCP and Claude](../connectors/).

## Environment variables

| Variable | Effect |
|---|---|
| `OPERIA_DATABASE_URL` | Sets the database and takes precedence over the workspace setting. |
| `OPERIA_LICENSE` | The content of your licence; takes priority over the one installed in *Settings › Licence*. See [Licence and plans](../licence/). |
| `OPERIA_UPDATE_CHECK=0` | Turns off the daily check for updates. |
