import { startAdvice } from './advice'
import { registerSystemExecutors } from './agents'
import { catalog } from './catalog'
import { databaseConfig, maskUrl, takeBackup } from './database'
import { db, getSetting, migrate } from './db'
import { seedProviders } from './gateway'
import { startHooks } from './hooks'
import { DEFAULT_LOCALE, setUiLocaleCache, t } from './i18n'
import { registerMcpExecutor } from './mcp/client'
import { startCollector } from './collect'
import { startOutcomes } from './outcomes'
import { startRoutines } from './routines'
import { startIndexer } from './search'
import { registerSimulation } from './simulation/world'
import { BRAND, homeDir } from './paths'
import { recordVersion, startUpdateChecks } from './updates'

// Démarrage : migrations, données de référence, câblage des modules.
// Les requêtes attendent la fin de cette initialisation (voir middleware).

let ready: Promise<void> | null = null

async function seedConnectors(): Promise<void> {
  // Valeurs de référence en anglais ; l'API les présente dans la langue de l'interface.
  const { connectors } = await catalog('en')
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

/** Données de référence (fournisseurs, connecteurs) : au démarrage et après un changement de base. */
export async function seedReference(): Promise<void> {
  setUiLocaleCache(await getSetting('ui.locale', DEFAULT_LOCALE))
  await seedProviders()
  await seedConnectors()
}

let lastError = ''

export function boot(): Promise<void> {
  ready ??= (async () => {
    const applied = await migrate().catch((error: Error) => {
      // Base injoignable : le message est affiché une fois, puis à chaque changement.
      if (error.message !== lastError) console.error(`[${BRAND.slug}] base de données : ${error.message}`)
      lastError = error.message
      throw error
    })
    lastError = ''
    if (applied.length) console.log(`[${BRAND.slug}] migrations: ${applied.join(', ')}`)
    const backup = takeBackup()
    if (backup) console.log(`[${BRAND.slug}] copie de la base avant migration : ${backup}`)
    await seedReference()
    await recordVersion(backup)
    registerMcpExecutor()
    registerSystemExecutors()
    registerSimulation()
    startHooks()
    startIndexer()
    startOutcomes()
    startCollector()
    startUpdateChecks()
    await startAdvice()
    // Une exécution interrompue par un arrêt du serveur ne doit pas rester « en cours ».
    const interrupted = t('errors.interrupted')
    await db().run.updateMany({ where: { status: 'running' }, data: { status: 'failed', error: interrupted, finishedAt: new Date() } })
    await db().task.updateMany({ where: { status: 'in_progress', missionId: { not: null } }, data: { status: 'failed', output: interrupted } })
    await db().mission.updateMany({ where: { status: { in: ['running', 'approved'] } }, data: { status: 'failed' } })
    // Correction interrompue : la version d'origine attend de nouveau l'utilisateur.
    await db().approval.updateMany({ where: { status: 'revising' }, data: { status: 'pending', result: interrupted } })
    // Après le tri ci-dessus : les routines reprennent d'après l'état réel de leurs missions.
    await startRoutines()
    console.log(`[${BRAND.slug}] workspace : ${homeDir()}`)
    if (databaseConfig().dialect !== 'sqlite') console.log(`[${BRAND.slug}] base : ${maskUrl(databaseConfig())}`)
  })().catch((error) => {
    ready = null
    throw error
  })
  return ready
}
