import crypto from 'node:crypto'
import fs from 'node:fs'
import { getCookie, getRequestHeader, setCookie, type H3Event } from 'h3'
import { LAUNCH_TTL, accessFile, mcpToken, readLaunchCode, same, workspaceId } from '../../bin/access.mjs'
import { masterKey } from './crypto'
import { homeDir } from './paths'

// Qui peut appeler Operia sur cette machine. Deux droits distincts :
//   - un navigateur reconnu (cookie) agit au nom de l'utilisateur : il valide, règle, publie ;
//   - un assistant externe (jeton MCP) lit et prépare, mais ne peut rien valider.
//
// Le navigateur est reconnu par un lien à usage unique, ouvert par « operia start » ou
// « operia open » (voir bin/access.mjs). Tout vit dans un fichier du workspace, et non
// dans la base : l'accès reste vérifié même si la base est injoignable. Ce fichier ne
// contient que des empreintes ; il est inutilisable sans la clé data/.secret.

const DAY = 86_400_000
const TTL = 180 * DAY
const MAX_SESSIONS = 30

interface Session { hash: string, openedAt: number, seenAt: number }
interface Access { mcp: string, sessions: Session[] }

const startedAt = Date.now()
/** Codes déjà utilisés, gardés le temps de leur validité. */
const used = new Map<string, number>()
let cached: { access: Access, at: number } | null = null

const digest = (value: string) => crypto.createHash('sha256').update(value).digest('hex')
const newSalt = () => crypto.randomBytes(16).toString('base64url')

function save(access: Access): void {
  const file = accessFile(homeDir())
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, `${JSON.stringify(access, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(temp, file)
  cached = { access, at: fs.statSync(file).mtimeMs }
}

function load(): Access {
  const file = accessFile(homeDir())
  // Relu quand il change : autre serveur sur le même workspace, ou fichier supprimé pour tout fermer.
  const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs
  if (cached && cached.at === at) return cached.access
  if (at !== undefined) {
    try {
      const { mcp, sessions } = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (typeof mcp === 'string' && mcp && Array.isArray(sessions)) {
        cached = { access: { mcp, sessions }, at }
        return cached.access
      }
    }
    catch { /* illisible : refait ci-dessous */ }
  }
  const access: Access = { mcp: newSalt(), sessions: [] }
  save(access)
  return access
}

/** Crée la clé et le fichier d'accès dès le démarrage : la ligne de commande en a besoin. */
export function prepareAccess(): void {
  masterKey()
  load()
}

export const currentWorkspace = () => workspaceId(masterKey())
// Un cookie vaut pour tous les ports de « localhost » : son nom porte le workspace, pour que
// deux Operia ouverts côte à côte ne se déconnectent pas l'un l'autre.
const cookieName = () => `operia_${currentWorkspace()}`

function giveCookie(event: H3Event, token: string): void {
  setCookie(event, cookieName(), token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: TTL / 1000 })
}

/** Session du navigateur qui appelle, ou null. Elle se prolonge à l'usage, une fois par jour. */
function sessionOf(event: H3Event): Session | null {
  const token = getCookie(event, cookieName())
  if (!token) return null
  const access = load()
  const hash = digest(token)
  const session = access.sessions.find(item => item.hash === hash)
  if (!session || Date.now() - session.seenAt > TTL) return null
  if (Date.now() - session.seenAt > DAY) {
    session.seenAt = Date.now()
    save(access)
    giveCookie(event, token)
  }
  return session
}

export const isOwner = (event: H3Event): boolean => sessionOf(event) !== null

/** Échange un code d'ouverture contre une session. false : code faux, périmé ou déjà utilisé. */
export function openSession(event: H3Event, code: unknown): boolean {
  const now = Date.now()
  for (const [key, until] of used) if (until < now) used.delete(key)
  const at = readLaunchCode(masterKey(), code)
  // Un code d'avant le démarrage a pu servir : le serveur ne s'en souvient plus, il le refuse.
  if (at === null || at < startedAt || at > now + 60_000 || now - at > LAUNCH_TTL || used.has(String(code))) return false
  used.set(String(code), at + LAUNCH_TTL)
  if (isOwner(event)) return true
  const token = crypto.randomBytes(32).toString('base64url')
  const access = load()
  const sessions = access.sessions.filter(item => now - item.seenAt <= TTL).sort((a, b) => b.seenAt - a.seenAt).slice(0, MAX_SESSIONS - 1)
  save({ ...access, sessions: [{ hash: digest(token), openedAt: now, seenAt: now }, ...sessions] })
  giveCookie(event, token)
  return true
}

/** Ferme les sessions des autres navigateurs. */
export function closeOtherSessions(event: H3Event): void {
  const current = sessionOf(event)
  const access = load()
  save({ ...access, sessions: access.sessions.filter(item => item.hash === current?.hash) })
}

export function hasMcpToken(event: H3Event): boolean {
  const [, token] = /^Bearer\s+(\S+)$/i.exec(getRequestHeader(event, 'authorization') ?? '') ?? []
  return Boolean(token) && same(token, mcpToken(masterKey(), load().mcp))
}

/** Nouveau jeton MCP : l'ancien cesse aussitôt de fonctionner. */
export function renewMcpToken(): void {
  save({ ...load(), mcp: newSalt() })
}

export function accessView() {
  const { mcp, sessions } = load()
  return { mcpToken: mcpToken(masterKey(), mcp), browsers: sessions.filter(item => Date.now() - item.seenAt <= TTL).length }
}

/** Commande qui fait reconnaître un navigateur, selon la façon dont Operia est installé. */
export function openCommand(): string {
  const mode = process.env.OPERIA_INSTALL || (import.meta.dev ? 'source' : '')
  return mode === 'source' ? 'pnpm run open' : mode === 'workspace' || mode === 'npx' ? 'npx operia open' : 'operia open'
}
