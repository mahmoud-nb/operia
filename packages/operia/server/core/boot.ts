import { registerSystemExecutors } from './agents'
import { catalog } from './catalog'
import { db, migrate } from './db'
import { seedProviders } from './gateway'
import { startHooks } from './hooks'
import { registerMcpExecutor } from './mcp/client'
import { BRAND, homeDir } from './paths'

// Démarrage : migrations, données de référence, câblage des modules.
// Les requêtes attendent la fin de cette initialisation (voir middleware).

let ready: Promise<void> | null = null

async function seedConnectors(): Promise<void> {
  const { connectors } = await catalog()
  for (const connector of connectors) {
    await db().connector.upsert({
      where: { slug: connector.slug },
      create: {
        slug: connector.slug,
        name: connector.name,
        category: connector.category,
        kind: connector.kind,
        description: connector.description,
        config: (connector.config ?? {}) as never,
        // Les connecteurs natifs sans secret et le mode manuel sont utilisables d'emblée.
        enabled: connector.kind === 'manual' || (connector.kind === 'native' && !connector.secretLabel),
      },
      update: { name: connector.name, category: connector.category, description: connector.description },
    })
  }
}

export function boot(): Promise<void> {
  ready ??= (async () => {
    const applied = await migrate()
    if (applied.length) console.log(`[${BRAND.slug}] migrations appliquées : ${applied.join(', ')}`)
    await seedProviders()
    await seedConnectors()
    registerMcpExecutor()
    registerSystemExecutors()
    startHooks()
    // Une exécution interrompue par un arrêt du serveur ne doit pas rester « en cours ».
    await db().run.updateMany({ where: { status: 'running' }, data: { status: 'failed', error: 'Interrompu par un arrêt du serveur.', finishedAt: new Date() } })
    await db().task.updateMany({ where: { status: 'in_progress', missionId: { not: null } }, data: { status: 'failed', output: 'Interrompu par un arrêt du serveur.' } })
    await db().mission.updateMany({ where: { status: { in: ['running', 'approved'] } }, data: { status: 'failed' } })
    console.log(`[${BRAND.slug}] workspace : ${homeDir()}`)
  })().catch((error) => {
    ready = null
    throw error
  })
  return ready
}
