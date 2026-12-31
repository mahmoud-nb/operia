import { createError, defineEventHandler, getRequestHeader, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import { isLocalHost, mcpPerson, openCommand, personOf } from '../core/access'
import { boot } from '../core/boot'
import { DatabaseError } from '../core/database'
import { t } from '../core/i18n'
import { hasSeat } from '../core/license'
import { atLeast, type Person } from '../core/person'
import { isReviewHost } from '../core/review-address'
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
//
// La page de relecture des clients (/review) répond sans compte : le code du lien en tient
// lieu. L'adresse qui lui est réservée n'ouvre qu'elle, tout le reste y est introuvable.

function extraHost(host: string): boolean {
  const extra = (process.env.OPERIA_ALLOWED_HOSTS ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  return extra.includes(host.toLowerCase())
}

const forbidden = (message: string) => createError({ statusCode: 403, statusMessage: 'Forbidden', message })
const unauthorized = (message: string) => createError({ statusCode: 401, statusMessage: 'Unauthorized', message })

/** Seules les pages d'Operia appellent Operia : un autre port de « localhost » est un autre site. */
function sameSite(event: H3Event, host: string, https: boolean, opening = false): boolean {
  const origin = getRequestHeader(event, 'origin')
  if (origin) {
    let from: URL | null = null
    try {
      from = new URL(origin)
    }
    catch { /* origine invalide */ }
    if (from?.host.toLowerCase() !== host.toLowerCase() || (https && from.protocol !== 'https:')) return false
  }
  const site = getRequestHeader(event, 'sec-fetch-site')
  return !site || site === 'same-origin' || site === 'none' || opening
}

/** Refus adressé à un client : un texte neutre, sans la page d'erreur de l'interface. */
function plain(event: H3Event, status: number, text: string): string {
  setResponseStatus(event, status)
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return text
}

export default defineEventHandler(async (event) => {
  const path = event.path ?? ''
  const mcp = path.startsWith('/mcp')
  const review = path.split('?')[0] === '/review'
  const host = getRequestHeader(event, 'host') ?? ''
  const local = isLocalHost(host)
  const team = !local && isTeamHost(host)
  const client = !local && !team && isReviewHost(host)
  if (client && !review) return plain(event, 404, 'Not Found')
  if (review) {
    if (!local && !team && !client) return plain(event, 403, 'Host not allowed.')
    // Le lien d'un client s'ouvre depuis sa messagerie, donc depuis un autre site.
    if (!sameSite(event, host, !local, event.method === 'GET')) return plain(event, 403, 'Origin not allowed.')
    // La page vérifie elle-même le code du lien (voir server/routes/review.ts).
    return
  }
  if (!path.startsWith('/api') && !mcp) return

  if (!local && !team && !extraHost(host)) throw forbidden('Host not allowed.')
  if (!local && !team && !mcp) throw forbidden(t('access.localOnly'))
  if (!sameSite(event, host, team)) throw forbidden('Origin not allowed.')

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

  // Plus de comptes que n'en couvre la licence : les derniers arrivés gardent la lecture.
  if (person && !person.owner && !(await hasSeat(person.id))) event.context.person = { ...person, role: 'viewer', limited: true } satisfies Person
})
