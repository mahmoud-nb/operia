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
  console.error(`Le dossier ${target} existe déjà et n'est pas vide.`)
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
  '# Base locale et clé de chiffrement des clés API : ne jamais versionner',
  'data/',
  '',
].join('\n'))

write('README.md', `# ${name}

Workspace [Operia](https://www.npmjs.com/package/operia) — le système d'exploitation de votre business.

\`\`\`bash
npm run start
\`\`\`

Le serveur démarre en local et ouvre l'interface dans votre navigateur, sans mot de passe.
Pour l'ouvrir dans un autre navigateur pendant qu'il tourne : \`npm run open\`.

## Contenu

| Chemin | Rôle |
|---|---|
| \`data/operia.db\` | Base SQLite : business, agents, tâches, journal |
| \`data/.secret\` | Clé de chiffrement des clés API — à sauvegarder, à ne jamais partager |
| \`businesses/<code>/memory/*.md\` | La mémoire métier, en Markdown : lisible, modifiable, versionnable |
| \`businesses/<code>/outputs/\` | Les livrables produits par les agents |

La mémoire et les livrables peuvent être versionnés avec git ; le dossier \`data/\` est ignoré.
`)

const agent = process.env.npm_config_user_agent ?? ''
const manager = agent.startsWith('pnpm') ? 'pnpm' : agent.startsWith('yarn') ? 'yarn' : agent.startsWith('bun') ? 'bun' : 'npm'
const relative = path.relative(process.cwd(), target) || '.'

console.log(`\n  Workspace créé : ${target}\n`)

let installed = false
if (install) {
  console.log(`  Installation d'Operia avec ${manager}…\n`)
  const result = spawnSync(manager, ['install'], { cwd: target, stdio: 'inherit', shell: process.platform === 'win32' })
  installed = result.status === 0
  if (!installed) console.error(`\n  L'installation a échoué. Relancez « ${manager} install » dans le dossier.`)
}

console.log(`
  Pour démarrer :

    cd ${relative}${installed ? '' : `\n    ${manager} install`}
    ${manager} run start
`)
