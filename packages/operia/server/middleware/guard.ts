import { createError, defineEventHandler, getRequestHeader } from 'h3'
import { hasMcpToken, isOwner, openCommand } from '../core/access'
import { boot } from '../core/boot'
import { DatabaseError } from '../core/database'
import { t } from '../core/i18n'
import { maintenance } from '../core/transfer'

// Operia est un serveur local qui détient des clés API et peut agir. Il vérifie donc :
//  1. l'adresse appelée et la page qui appelle (DNS rebinding, autres sites, autres
//     serveurs locaux) ;
//  2. qui appelle : un navigateur reconnu pour l'API, le jeton MCP pour un assistant
//     (voir core/access.ts). Un simple programme de la machine n'a ni l'un ni l'autre.
//
// OPERIA_ALLOWED_HOSTS n'ouvre que MCP à d'autres adresses : l'interface reste locale
// tant qu'il n'existe pas de comptes.

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i

function extraHost(host: string): boolean {
  const extra = (process.env.OPERIA_ALLOWED_HOSTS ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  return extra.includes(host.toLowerCase())
}

const forbidden = (message: string) => createError({ statusCode: 403, statusMessage: 'Forbidden', message })
const unauthorized = (message: string) => createError({ statusCode: 401, statusMessage: 'Unauthorized', message })

export default defineEventHandler(async (event) => {
  const path = event.path ?? ''
  const mcp = path.startsWith('/mcp')
  if (!path.startsWith('/api') && !mcp) return

  const host = getRequestHeader(event, 'host') ?? ''
  if (!LOCAL.test(host) && !extraHost(host)) throw forbidden('Host not allowed.')
  if (!LOCAL.test(host) && !mcp) throw forbidden(t('access.localOnly'))

  // Seules les pages d'Operia appellent Operia : un autre port de « localhost » est un autre site.
  const origin = getRequestHeader(event, 'origin')
  if (origin) {
    let originHost = ''
    try {
      originHost = new URL(origin).host
    }
    catch { /* origine invalide */ }
    if (originHost.toLowerCase() !== host.toLowerCase()) throw forbidden('Origin not allowed.')
  }
  const site = getRequestHeader(event, 'sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') throw forbidden('Origin not allowed.')

  const session = path.split('?')[0] === '/api/session'
  if (mcp) {
    if (!hasMcpToken(event)) throw unauthorized(t('access.mcp'))
  }
  else if (session) {
    // Reconnaître un navigateur ne dépend pas de la base de données.
    if (event.method === 'POST') return
  }
  else if (!isOwner(event)) {
    throw unauthorized(t('access.locked', { command: openCommand() }))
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
      data: { database: true, code: error.code, ...(session ? {} : { detail: error.detail }) },
    })
  })
})
