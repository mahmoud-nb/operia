import { createError, defineEventHandler, getRequestHeader } from 'h3'
import { isLocalHost, mcpPerson, openCommand, personOf } from '../core/access'
import { boot } from '../core/boot'
import { DatabaseError } from '../core/database'
import { t } from '../core/i18n'
import { atLeast, type Person } from '../core/person'
import { isTeamHost, teamActive } from '../core/team'
import { maintenance } from '../core/transfer'

// Operia détient des clés API et peut agir. Il vérifie donc, avant toute route :
//  1. l'adresse appelée et la page qui appelle (DNS rebinding, autres sites, autres
//     serveurs locaux) ;
//  2. qui appelle : un navigateur reconnu pour l'API, un jeton pour un assistant MCP
//     (voir core/access.ts). Ce que cette personne peut faire est vérifié route par
//     route dans core/roles.ts.
//
// L'interface répond sur cet ordinateur et, en mode équipe, à la seule adresse HTTPS
// indiquée par le propriétaire. OPERIA_ALLOWED_HOSTS n'ouvre que MCP à d'autres adresses.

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
  const local = isLocalHost(host)
  const team = !local && isTeamHost(host)
  if (!local && !team && !extraHost(host)) throw forbidden('Host not allowed.')
  if (!local && !team && !mcp) throw forbidden(t('access.localOnly'))

  // Seules les pages d'Operia appellent Operia : un autre port de « localhost » est un autre site.
  const origin = getRequestHeader(event, 'origin')
  if (origin) {
    let from: URL | null = null
    try {
      from = new URL(origin)
    }
    catch { /* origine invalide */ }
    if (from?.host.toLowerCase() !== host.toLowerCase() || (team && from.protocol !== 'https:')) throw forbidden('Origin not allowed.')
  }
  const site = getRequestHeader(event, 'sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') throw forbidden('Origin not allowed.')

  const session = path.split('?')[0] === '/api/session'
  let person: Person | null = null
  if (mcp) {
    person = mcpPerson(event)
    if (!person) throw unauthorized(t('access.mcp'))
  }
  else if (session) {
    // Reconnaître un navigateur ne dépend pas de la base de données.
    if (event.method !== 'GET') return
  }
  else {
    person = personOf(event)
    if (!person) throw unauthorized(teamActive() ? t('team.signInFirst') : t('access.locked', { command: openCommand() }))
  }
  event.context.person = person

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
      data: { database: true, code: error.code, ...(person && atLeast(person, 'admin') ? { detail: error.detail } : {}) },
    })
  })
})
