import path from 'node:path'
import { defineConfig } from 'prisma/config'

// Utilisé uniquement par la CLI Prisma en développement (génération du client,
// création des migrations). À l'exécution, Operia applique lui-même les migrations
// embarquées sur la base du workspace (voir server/core/db.ts).
const home = process.env.OPERIA_HOME || path.resolve(process.cwd(), '.operia')

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL || `file:${path.join(home, 'data', 'dev-schema.db')}`,
  },
})
