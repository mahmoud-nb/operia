// Chargé avant le serveur de test (node --import) : il y remplace la clé publique d'Operia par
// celle du lancement en cours. Le build testé reste celui qui est publié, sans option cachée.
import { registerHooks } from 'node:module'
import { OFFICIAL_KEY } from './license-key.mjs'

registerHooks({
  load(url, context, next) {
    const module = next(url, context)
    const source = url.includes('/server/chunks/') && module.source ? Buffer.from(module.source).toString('utf8') : ''
    return source.includes(OFFICIAL_KEY) ? { ...module, source: source.replaceAll(OFFICIAL_KEY, process.env.OPERIA_TEST_PUBLIC_KEY) } : module
  },
})
