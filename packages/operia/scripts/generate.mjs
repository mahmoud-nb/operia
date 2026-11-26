// Génère les clients Prisma : SQLite (schéma de référence), PostgreSQL et MySQL / MariaDB.
//   pnpm generate
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { root, writeVariants } from './prisma-variants.mjs'

const prisma = path.join(root, 'node_modules', 'prisma', 'build', 'index.js')
const run = args => execFileSync(process.execPath, [prisma, ...args], { cwd: root, stdio: 'inherit' })

run(['generate'])
for (const file of Object.values(writeVariants())) run(['generate', '--schema', path.relative(root, file)])
execFileSync(process.execPath, [path.join(root, 'scripts', 'patch-prisma.mjs')], { cwd: root, stdio: 'inherit' })
