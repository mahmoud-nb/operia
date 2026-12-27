import crypto from 'node:crypto'
import { getCookie, getRequestHeader, setCookie, type H3Event } from 'h3'
import { LAUNCH_TTL, accessFile, mcpToken, readLaunchCode, same, workspaceId } from '../../bin/access.mjs'
import { masterKey } from './crypto'
import { jsonFile } from './json-file'
import { homeDir } from './paths'
import { SOLO, type Person } from './person'
import { activeMembers, findMember, mustEnrol, ownerId, personOfMember, renewMemberToken, teamActive } from './team'

// Qui appelle Operia. Deux droits distincts :
//   - un navigateur reconnu (cookie) agit au nom d'une personne, dans la limite de son rôle ;
//   - un assistant externe (jeton MCP) lit et prépare, mais ne peut rien valider.
//
// En solo, un navigateur est reconnu par un lien à usage unique, ouvert par « operia start »
// ou « operia open » (voir bin/access.mjs) ; il n'y a pas de compte. En mode équipe (voir
// team.ts), chacun se connecte avec son compte, et ce lien reste l'accès du propriétaire
// depuis l'ordinateur où Operia est installé, même s'il a perdu son mot de passe ou son
// téléphone : qui peut lancer cette commande peut déjà lire toutes les données.
//
// Tout vit dans un fichier du workspace, et non dans la base : l'accès reste vérifié même
// si la base est injoignable. Ce fichier ne contient que des empreintes ; il est
// inutilisable sans la clé data/.secret.

const DAY = 86_400_000
/** Session inutilisée : six mois sur sa propre machine, un mois avec un compte. */
const ttl = () => (teamActive() ? 30 : 180) * DAY
const MAX_SESSIONS = 30
const MAX_PER_MEMBER = 10
/** Durée pendant laquelle un navigateur ouvert depuis cet ordinateur peut refaire ses accès sans les anciens. */
const TRUST_TTL = 15 * 60_000

/** `user` : compte connecté ; absent en solo. `local` : ouverte par le lien de cet ordinateur. */
interface Session { hash: string, openedAt: number, seenAt: number, user?: string, local?: boolean }
interface Access { mcp: string, sessions: Session[] }

const startedAt = Date.now()
/** Codes déjà utilisés, gardés le temps de leur validité. */
const used = new Map<string, number>()

const digest = (value: string) => crypto.createHash('sha256').update(value).digest('hex')
const newSalt = () => crypto.randomBytes(16).toString('base64url')

const { load, save } = jsonFile<Access>(() => accessFile(homeDir()), (content) => {
  try {
    const { mcp, sessions } = JSON.parse(content ?? '')
    if (typeof mcp === 'string' && mcp && Array.isArray(sessions)) return { value: { mcp, sessions } }
  }
  catch { /* absent ou illisible : refait, tout le monde est déconnecté */ }
  return { value: { mcp: newSalt(), sessions: [] }, save: true }
})

/** Crée la clé et le fichier d'accès dès le démarrage : la ligne de commande en a besoin. */
export function prepareAccess(): void {
  masterKey()
  load()
}

export const currentWorkspace = () => workspaceId(masterKey())
export const isLocalHost = (host: string): boolean => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)

// Un cookie vaut pour tous les ports de « localhost » : son nom porte le workspace, pour que
// deux Operia ouverts côte à côte ne se déconnectent pas l'un l'autre.
const cookieName = () => `operia_${currentWorkspace()}`

function giveCookie(event: H3Event, token: string, maxAge = ttl() / 1000): void {
  // Hors de cet ordinateur, l'adresse est toujours en HTTPS (voir team.ts) : le cookie n'en sort pas.
  const secure = !isLocalHost(getRequestHeader(event, 'host') ?? '')
  setCookie(event, cookieName(), token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge, secure })
}

/**
 * Une session vaut pour le mode où elle a été ouverte : sans compte en solo, avec un compte présent
 * en équipe. Si la double authentification devient obligatoire, qui ne l'a pas se reconnecte.
 */
function valid(session: Session): boolean {
  if (Date.now() - session.seenAt > ttl()) return false
  if (!teamActive()) return !session.user
  const member = session.user ? findMember(session.user) : null
  return Boolean(member && (session.local || !mustEnrol(member)))
}

/** Session du navigateur qui appelle, ou null. Elle se prolonge à l'usage, une fois par jour. */
function sessionOf(event: H3Event): Session | null {
  const token = getCookie(event, cookieName())
  if (!token) return null
  const access = load()
  const hash = digest(token)
  const session = access.sessions.find(item => item.hash === hash)
  if (!session || !valid(session)) return null
  if (Date.now() - session.seenAt > DAY) {
    session.seenAt = Date.now()
    save(access)
    // Un flux déjà commencé ne peut plus recevoir de cookie.
    if (!event.node.res.headersSent) giveCookie(event, token)
  }
  return session
}

/** Personne au nom de qui ce navigateur agit, avec ses droits du moment. */
export function personOf(event: H3Event): Person | null {
  const session = sessionOf(event)
  if (!session) return null
  return session.user ? personOfMember(findMember(session.user)!) : SOLO
}

const isLocalSession = (event: H3Event): boolean => Boolean(sessionOf(event)?.local)
/** Navigateur que « operia open » vient d'ouvrir : l'accès à l'ordinateur remplace mot de passe et code. */
export const isTrusted = (event: H3Event): boolean => isLocalSession(event) && Date.now() - sessionOf(event)!.openedAt < TRUST_TTL

/** Ouvre une session pour ce navigateur ; la sienne, s'il en avait une, est remplacée. */
export function startSession(event: H3Event, user?: string, local = false): void {
  const now = Date.now()
  const token = crypto.randomBytes(32).toString('base64url')
  const access = load()
  const previous = getCookie(event, cookieName())
  const others = access.sessions.filter(item => valid(item) && item.hash !== digest(previous ?? '')).sort((a, b) => b.seenAt - a.seenAt)
  const own = others.filter(item => item.user === user).slice(0, (user ? MAX_PER_MEMBER : MAX_SESSIONS) - 1)
  save({ ...access, sessions: [{ hash: digest(token), openedAt: now, seenAt: now, ...(user ? { user } : {}), ...(local ? { local } : {}) }, ...own, ...others.filter(item => item.user !== user)] })
  giveCookie(event, token)
}

/** Échange un code d'ouverture contre une session. false : code faux, périmé ou déjà utilisé. */
export function openSession(event: H3Event, code: unknown): boolean {
  const now = Date.now()
  for (const [key, until] of used) if (until < now) used.delete(key)
  const at = readLaunchCode(masterKey(), code)
  // Un code d'avant le démarrage a pu servir : le serveur ne s'en souvient plus, il le refuse.
  if (at === null || at < startedAt || at > now + 60_000 || now - at > LAUNCH_TTL || used.has(String(code))) return false
  used.set(String(code), at + LAUNCH_TTL)
  if (!personOf(event)?.owner || (teamActive() && !isTrusted(event))) startSession(event, teamActive() ? ownerId() : undefined, true)
  return true
}

/** Ferme la session de ce navigateur. */
export function endSession(event: H3Event): void {
  const hash = digest(getCookie(event, cookieName()) ?? '')
  const access = load()
  save({ ...access, sessions: access.sessions.filter(item => item.hash !== hash) })
  giveCookie(event, '', 0)
}

/** Rouvre la session de cette personne ici, et ferme toutes ses autres. */
export function renewSession(event: H3Event, user: string): void {
  const local = isLocalSession(event)
  closeSessionsOf(user)
  startSession(event, user, local)
}

/** Ferme toutes les sessions d'un compte. */
export function closeSessionsOf(user: string): void {
  const access = load()
  save({ ...access, sessions: access.sessions.filter(item => item.user !== user) })
}

/** Ferme les sessions de la même personne dans les autres navigateurs. */
export function closeOtherSessions(event: H3Event): void {
  const current = sessionOf(event)
  const access = load()
  save({ ...access, sessions: access.sessions.filter(item => item.hash === current?.hash || item.user !== current?.user) })
}

/** Ferme toutes les sessions et en rouvre une ici : passage au mode équipe, ou retour au solo. */
export function restartSessions(event: H3Event, user?: string): void {
  save({ ...load(), sessions: [] })
  startSession(event, user)
}

// ───────────── Assistants externes (MCP) ─────────────

/** Le propriétaire (ou l'utilisateur seul) a le jeton du workspace, que « operia mcp » affiche. */
const tokenOf = (person: Person) => mcpToken(masterKey(), person.owner ? load().mcp : findMember(person.id)?.mcp ?? newSalt())

/** Personne dont l'assistant présente le jeton, ou null. */
export function mcpPerson(event: H3Event): Person | null {
  const [, token] = /^Bearer\s+(\S+)$/i.exec(getRequestHeader(event, 'authorization') ?? '') ?? []
  if (!token) return null
  const candidates = teamActive() ? activeMembers().map(personOfMember) : [SOLO]
  return candidates.find(person => same(token, tokenOf(person))) ?? null
}

/** Nouveau jeton MCP : l'ancien cesse aussitôt de fonctionner. */
export function renewMcpToken(person: Person): void {
  if (person.owner) save({ ...load(), mcp: newSalt() })
  else renewMemberToken(person.id)
}

export function accessView(person: Person) {
  const own = load().sessions.filter(item => valid(item) && (item.user ?? '') === person.id)
  return { mcpToken: tokenOf(person), browsers: own.length }
}

/** Commande qui fait reconnaître un navigateur, selon la façon dont Operia est installé. */
export function openCommand(): string {
  const mode = process.env.OPERIA_INSTALL || (import.meta.dev ? 'source' : '')
  return mode === 'source' ? 'pnpm run open' : mode === 'workspace' || mode === 'npx' ? 'npx operia open' : 'operia open'
}
