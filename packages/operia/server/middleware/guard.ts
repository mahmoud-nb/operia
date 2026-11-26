import { createError, defineEventHandler, getRequestHeader } from 'h3'
import { boot } from '../core/boot'
import { DatabaseError } from '../core/database'
import { t } from '../core/i18n'
import { maintenance } from '../core/transfer'

// Operia est un serveur local qui détient des clés API et peut agir : il n'accepte
// que les requêtes adressées à la machine elle-même (protection contre le DNS
// rebinding et les pages web tierces qui tenteraient d'appeler l'API).

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i

function allowed(host: string): boolean {
  if (LOCAL.test(host)) return true
  const extra = (process.env.OPERIA_ALLOWED_HOSTS ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  return extra.includes(host.toLowerCase())
}

export default defineEventHandler(async (event) => {
  const path = event.path ?? ''
  if (!path.startsWith('/api') && !path.startsWith('/mcp')) return

  const host = getRequestHeader(event, 'host') ?? ''
  if (!allowed(host)) throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Host not allowed.' })

  const origin = getRequestHeader(event, 'origin')
  if (origin) {
    let originHost = ''
    try {
      originHost = new URL(origin).host
    }
    catch { /* origine invalide */ }
    if (!allowed(originHost)) throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Origin not allowed.' })
  }

  // Changement de base en cours : seul l'avancement du transfert reste consultable.
  if (maintenance() && !path.startsWith('/api/database')) {
    throw createError({ statusCode: 503, statusMessage: 'Service Unavailable', message: t('database.maintenance') })
  }

  await boot().catch((error) => {
    if (!(error instanceof DatabaseError)) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Service Unavailable',
      message: t(`database.errors.${error.code}`, error.params),
      data: { database: true, code: error.code, detail: error.detail },
    })
  })
})
