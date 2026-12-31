#!/usr/bin/env node
// npx create-operia [dossier] [--no-install]
// Crée un workspace Operia : un dossier qui contiendra la base locale, la mémoire
// métier (Markdown) et les livrables, avec un script « start ».
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
// Les deux paquets sont publiés ensemble, avec le même numéro de version.
const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const install = !args.includes('--no-install')
const target = path.resolve(args.find(a => !a.startsWith('-')) ?? 'operia-workspace')
const name = path.basename(target).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'operia-workspace'

if (fs.existsSync(target) && fs.readdirSync(target).length) {
  console.error(`The folder ${target} already exists and is not empty.`)
  process.exit(1)
}

fs.mkdirSync(path.join(target, 'data'), { recursive: true })
const write = (file, content) => fs.writeFileSync(path.join(target, file), content)

write('package.json', `${JSON.stringify({
  name,
  private: true,
  version: '0.0.0',
  scripts: { start: 'operia start', open: 'operia open', mcp: 'operia mcp' },
  dependencies: { operia: `^${version}` },
}, null, 2)}\n`)

write('operia.json', `${JSON.stringify({ name, createdAt: new Date().toISOString() }, null, 2)}\n`)

write('.gitignore', [
  'node_modules',
  '# Local database and encryption key for API keys: never commit',
  'data/',
  '',
].join('\n'))

write('README.md', `# ${name}

[Operia](https://www.npmjs.com/package/operia) workspace — the operating system for your business.

\`\`\`bash
npm run start
\`\`\`

The server starts locally and opens the interface in your browser, without a password.
To open it in another browser while it is running: \`npm run open\`.

## Contents

| Path | Purpose |
|---|---|
| \`data/operia.db\` | SQLite database: businesses, agents, tasks, log |
| \`data/.secret\` | Encryption key for API keys — back it up, never share it |
| \`businesses/<code>/memory/*.md\` | The business memory, in Markdown: readable, editable, ready for version control |
| \`businesses/<code>/outputs/\` | The deliverables produced by the agents |

The memory and deliverables can be versioned with git; the \`data/\` folder is ignored.
`)

const agent = process.env.npm_config_user_agent ?? ''
const manager = agent.startsWith('pnpm') ? 'pnpm' : agent.startsWith('yarn') ? 'yarn' : agent.startsWith('bun') ? 'bun' : 'npm'
const relative = path.relative(process.cwd(), target) || '.'

console.log(`\n  Workspace created: ${target}\n`)

let installed = false
if (install) {
  console.log(`  Installing Operia with ${manager}…\n`)
  const result = spawnSync(manager, ['install'], { cwd: target, stdio: 'inherit', shell: process.platform === 'win32' })
  installed = result.status === 0
  if (!installed) console.error(`\n  The installation failed. Run "${manager} install" again in the folder.`)
}

console.log(`
  To start:

    cd ${relative}${installed ? '' : `\n    ${manager} install`}
    ${manager} run start
`)
