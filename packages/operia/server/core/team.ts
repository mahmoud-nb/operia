import crypto from 'node:crypto'
import path from 'node:path'
import { promisify } from 'node:util'
import { createError } from 'h3'
import { decrypt, encrypt } from './crypto'
import { fail, t } from './i18n'
import { jsonFile } from './json-file'
import { dataDir } from './paths'
import { SOLO, isRole, type Person, type Role } from './person'
import { reviewAddress } from './review-address'
import { cleanCode, enrolment, newRecoveryCodes, newSecret, periodOf, recoveryHash } from './second-factor'

// Mode équipe : les comptes, leurs rôles et les business que chacun peut ouvrir.
// Tant qu'il n'est pas activé, Operia reste sans compte ni mot de passe.
//
// Les comptes vivent dans un fichier du workspace (data/team.json), à côté de la clé et
// des sessions, et non dans la base : l'accès reste vérifié même si la base est
// injoignable, et suit le workspace quand on change de base. Aucun mot de passe ni lien
// n'y est lisible, seulement leurs empreintes ; la clé de double authentification y est
// chiffrée avec la clé du workspace.

const INVITE_TTL = 7 * 86_400_000
const MIN_PASSWORD = 12
const MAX_PASSWORD = 200

export interface Member {
  id: string
  name: string
  email: string
  role: Role
  /** null = tous les business. */
  businesses: string[] | null
  /** Vide tant que la personne n'a pas choisi son mot de passe. */
  password: string
  locale: string
  /** Double authentification ; null = mot de passe seul. */
  second?: SecondFactor | null
  /** Sel de son jeton MCP ; celui du propriétaire est dans access.json (« operia mcp » l'affiche). */
  mcp: string
  invite: { hash: string, until: number } | null
  createdAt: number
  seenAt: number
  owner: boolean
  /** Retirée : il ne reste que son nom, pour que le journal reste lisible. */
  removed: boolean
}

interface SecondFactor {
  secret: string
  /** Période du dernier code accepté : un code ne sert qu'une fois. */
  period: number
  /** Empreintes des codes de secours restants. */
  recovery: string[]
  since: number
}

/** `required` : la double authentification est exigée de tous. */
interface Team { active: boolean, address: string, required?: boolean, members: Member[] }

const store = jsonFile<Team>(() => path.join(dataDir(), 'team.json'), (content) => {
  if (content === null) return { value: { active: false, address: '', members: [] } }
  try {
    const { active, address, required, members } = JSON.parse(content)
    if (typeof active === 'boolean' && Array.isArray(members)) return { value: { active, address: String(address ?? ''), required: required === true, members } }
  }
  catch { /* signalé ci-dessous */ }
  // Jamais de retour silencieux au mode sans compte : le fichier est à restaurer.
  throw new Error('data/team.json is unreadable. Restore it from a backup.')
})

const update = (change: (team: Team) => Team) => store.save(change(structuredClone(store.load())))
const digest = (value: string) => crypto.createHash('sha256').update(value).digest('hex')
const newSalt = () => crypto.randomBytes(16).toString('base64url')
const refuse = (statusCode: number, key: string, params?: Record<string, unknown>) => createError({ statusCode, message: t(key, params) })

export const teamActive = (): boolean => store.load().active
export const teamAddress = (): string => (teamActive() ? store.load().address : '')
export const isTeamHost = (host: string): boolean => Boolean(teamAddress()) && new URL(teamAddress()).host === host.toLowerCase()

const present = () => store.load().members.filter(member => !member.removed)
export const findMember = (id: string): Member | null => present().find(member => member.id === id) ?? null
export const ownerId = (): string => present().find(member => member.owner)?.id ?? ''
/** Double authentification exigée, et pas encore activée par cette personne. */
export const mustEnrol = (member: Member): boolean => Boolean(store.load().required) && !member.second
/** Personnes ayant un accès, pour reconnaître leur jeton MCP. Celui du propriétaire se lit sur l'ordinateur même. */
export const activeMembers = (): Member[] => (teamActive() ? present().filter(member => member.password && (member.owner || !mustEnrol(member))) : [])

/** Noms de toutes les personnes, y compris retirées : le journal les cite encore. */
export const people = () => store.load().members.map(({ id, name, owner }) => ({ id, name, owner }))

export const personOfMember = ({ id, name, role, businesses, owner, locale }: Member): Person => ({ id, name, role, businesses: role === 'admin' ? null : businesses, owner, locale })

const memberView = ({ password, invite, mcp, removed, second, ...member }: Member) => ({
  ...member,
  twoFactor: Boolean(second),
  businesses: member.role === 'admin' ? null : member.businesses,
  state: password ? 'active' : invite && invite.until > Date.now() ? 'invited' : 'expired',
})
export const teamView = () => ({ active: teamActive(), address: store.load().address, required: Boolean(store.load().required), members: teamActive() ? present().map(memberView) : [] })

// ───────────── Mots de passe ─────────────

const scrypt = promisify<string, Buffer, number, crypto.ScryptOptions, Buffer>(crypto.scrypt)
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
/** Vérifications simultanées : au-delà, on refuse plutôt que d'occuper toute la machine. */
const MAX_HASHING = 4
let hashing = 0

async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (hashing >= MAX_HASHING) throw refuse(429, 'team.busy')
  hashing++
  try {
    return await scrypt(password.normalize('NFKC'), salt, 32, COST)
  }
  finally {
    hashing--
  }
}

async function hashPassword(value: unknown): Promise<string> {
  const password = String(value ?? '')
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw refuse(400, 'team.passwordLength', { min: MIN_PASSWORD, max: MAX_PASSWORD })
  const salt = crypto.randomBytes(16)
  return `scrypt1:${salt.toString('base64')}:${(await derive(password, salt)).toString('base64')}`
}

async function matches(value: unknown, stored: string): Promise<boolean> {
  const [version, salt, hash] = stored.split(':')
  const password = String(value ?? '').slice(0, MAX_PASSWORD + 1)
  // Compte inconnu ou sans mot de passe : même durée de calcul, pour ne rien révéler.
  const derived = await derive(password, Buffer.from(salt || 'AAAAAAAAAAAAAAAAAAAAAA==', 'base64'))
  return version === 'scrypt1' && Boolean(hash) && crypto.timingSafeEqual(derived, Buffer.from(hash!, 'base64'))
}

// ───────────── Connexion ─────────────

/** Échecs par compte : au cinquième, attente de 30 s, doublée à chaque nouvel échec (15 min au plus). */
const failures = new Map<string, { count: number, until: number }>()

function assertNotBlocked(id: string): void {
  const wait = (failures.get(id)?.until ?? 0) - Date.now()
  if (wait > 0) throw refuse(429, 'team.tooMany', { n: Math.ceil(wait / 60_000) })
}
function noteFailure(id: string): void {
  const count = (failures.get(id)?.count ?? 0) + 1
  failures.set(id, { count, until: count < 5 ? 0 : Date.now() + Math.min(900_000, 30_000 * 2 ** (count - 5)) })
}

async function verify(member: Member | null, password: unknown, key: string): Promise<Member> {
  if (member) assertNotBlocked(member.id)
  const ok = await matches(password, member?.password ?? '')
  if (!member || !ok) {
    if (member) noteFailure(member.id)
    throw refuse(401, key)
  }
  failures.delete(member.id)
  return member
}

const cleanEmail = (value: unknown) => String(value ?? '').trim().toLowerCase()

export async function signIn(email: unknown, password: unknown): Promise<Entry> {
  if (!teamActive()) throw refuse(401, 'team.badLogin')
  return enter(await verify(present().find(item => item.email === cleanEmail(email)) ?? null, password, 'team.badLogin'))
}

/** `trusted` : navigateur que « operia open » vient d'ouvrir ; il prouve l'accès à l'ordinateur lui-même. */
export async function changePassword(id: string, current: unknown, next: unknown, trusted: boolean): Promise<void> {
  if (!trusted) await checkPassword(account(id), current)
  const password = await hashPassword(next)
  change(id, { password })
}

function account(id: string): Member {
  const member = findMember(id)
  if (!member) throw refuse(404, 'errors.notFound')
  return member
}

/** Mot de passe redemandé à une personne connectée. 401 fermerait sa session dans l'interface. */
async function checkPassword(member: Member, password: unknown): Promise<void> {
  await verify(member, password, 'team.badPassword').catch((error) => {
    throw error?.statusCode === 401 ? refuse(400, 'team.badPassword') : error
  })
}

// ───────────── Double authentification ─────────────

// Entre le mot de passe et le code, le navigateur ne reçoit qu'un ticket, sans aucun droit.
// Les tickets restent en mémoire : après un redémarrage, on recommence par le mot de passe.
const TICKET_TTL = 10 * 60_000
/** `secret` : clé proposée au téléphone, enregistrée quand un premier code la confirme. */
interface Ticket { user: string, password: string, secret: string, until: number }
const tickets = new Map<string, Ticket>()

function newTicket(member: Member, secret: string): string {
  for (const [key, { until }] of tickets) if (until < Date.now()) tickets.delete(key)
  const ticket = crypto.randomBytes(32).toString('base64url')
  tickets.set(digest(ticket), { user: member.id, password: member.password, secret, until: Date.now() + TICKET_TTL })
  return ticket
}

/** Un ticket ne vaut plus rien si le mot de passe a changé ou si la personne est partie. */
function readTicket(value: unknown): { key: string, member: Member, secret: string } {
  const key = digest(String(value ?? ''))
  const ticket = tickets.get(key)
  const member = teamActive() && ticket && ticket.until > Date.now() ? findMember(ticket.user) : null
  if (!member || member.password !== ticket!.password) throw refuse(401, 'team.second.expired')
  return { key, member, secret: ticket!.secret }
}

type Enrolment = ReturnType<typeof enrolment>
/** Suite d'un mot de passe juste : connecté, ou une étape de plus. */
export type Entry = { step: 'done', member: Member, recovery?: string[], left?: number } | { step: 'code', ticket: string } | ({ step: 'setup', ticket: string } & Enrolment)

function enter(member: Member): Entry {
  if (member.second) return { step: 'code', ticket: newTicket(member, '') }
  if (!mustEnrol(member)) return { step: 'done', member: touch(member.id) }
  const secret = newSecret()
  return { step: 'setup', ticket: newTicket(member, secret), ...enrolment(member.email, secret) }
}

/** Seconde étape de la connexion : le code du téléphone, ou un code de secours. */
export function finishSignIn(ticket: unknown, code: unknown): Entry {
  const { key, member, secret } = readTicket(ticket)
  // Activée ou retirée entre-temps, depuis un autre navigateur ou par un administrateur.
  if (Boolean(secret) === Boolean(member.second)) throw refuse(401, 'team.second.expired')
  const result = secret ? { recovery: enable(member, secret, code, 401) } : useCode(member, code, 401)
  tickets.delete(key)
  return { step: 'done', member: touch(member.id), ...result }
}

/** Vérifie un code et le consomme. Les essais sont comptés à part : un mot de passe juste ne les efface pas. */
function useCode(member: Member, value: unknown, status: number): { left?: number } {
  const attempts = `${member.id}:code`
  assertNotBlocked(attempts)
  const second = member.second!
  const code = cleanCode(value)
  const period = periodOf(decrypt(second.secret), code)
  const recovery = second.recovery.filter(hash => hash !== recoveryHash(member.id, code))
  const rescued = recovery.length < second.recovery.length
  if (!rescued && (period === null || period <= second.period)) {
    noteFailure(attempts)
    throw refuse(status, 'team.second.badCode')
  }
  failures.delete(attempts)
  change(member.id, { second: rescued ? { ...second, recovery } : { ...second, period: period! } })
  return rescued ? { left: recovery.length } : {}
}

/** Enregistre la clé une fois que le téléphone donne un code juste. Rend les codes de secours, montrés une seule fois. */
function enable(member: Member, secret: string, code: unknown, status: number): string[] {
  const period = periodOf(secret, cleanCode(code))
  if (period === null) throw refuse(status, 'team.second.badCode')
  const codes = newRecoveryCodes()
  failures.delete(`${member.id}:code`)
  change(member.id, { second: { secret: encrypt(secret), period, recovery: codes.map(item => recoveryHash(member.id, item)), since: Date.now() } })
  return codes
}

/** Preuve demandée avant de toucher à sa protection : une session ouverte ne suffit pas. */
async function prove(member: Member, input: Record<string, unknown>, trusted: boolean): Promise<void> {
  if (trusted) return
  await checkPassword(member, input.password)
  if (member.second) useCode(findMember(member.id)!, input.code, 400)
}

export function secondView(id: string) {
  const second = findMember(id)?.second
  return { active: Boolean(second), since: second?.since ?? 0, left: second?.recovery.length ?? 0, required: Boolean(store.load().required) }
}

/** Première activation, ou nouveau téléphone : l'ancien reste valable jusqu'au premier code du nouveau. */
export async function startSecond(id: string, input: Record<string, unknown>, trusted: boolean): Promise<{ ticket: string } & Enrolment> {
  const member = account(id)
  await prove(member, input, trusted)
  const secret = newSecret()
  return { ticket: newTicket(member, secret), ...enrolment(member.email, secret) }
}

export function confirmSecond(id: string, ticket: unknown, code: unknown): string[] {
  const { key, member, secret } = (() => {
    try {
      return readTicket(ticket)
    }
    catch { throw refuse(400, 'team.second.expired') }
  })()
  if (member.id !== id || !secret) throw refuse(400, 'team.second.expired')
  const codes = enable(member, secret, code, 400)
  tickets.delete(key)
  return codes
}

/** Nouveaux codes de secours : les anciens ne servent plus. */
export async function renewRecovery(id: string, input: Record<string, unknown>, trusted: boolean): Promise<string[]> {
  if (!account(id).second) fail('team.second.inactive')
  await prove(account(id), input, trusted)
  const codes = newRecoveryCodes()
  change(id, { second: { ...account(id).second!, recovery: codes.map(code => recoveryHash(id, code)) } })
  return codes
}

export async function disableSecond(id: string, input: Record<string, unknown>, trusted: boolean): Promise<void> {
  if (store.load().required) fail('team.second.required')
  await prove(account(id), input, trusted)
  change(id, { second: null })
}

/** Exigée de toute l'équipe : qui ne l'a pas encore l'active à sa prochaine connexion. */
export function requireSecond(required: boolean, by: string): void {
  if (required && !account(by).second) fail('team.second.ownFirst')
  update(team => ({ ...team, required }))
}

/** Téléphone et codes de secours perdus : la personne repart de son mot de passe. */
export function resetSecond(id: string, by: string): string {
  const { name, second } = editable(id, by)
  if (!second) fail('team.second.inactive')
  failures.delete(`${id}:code`)
  change(id, { second: null })
  return name
}

// ───────────── Invitations ─────────────

function newInvite(): { code: string, invite: Member['invite'] } {
  const code = crypto.randomBytes(32).toString('base64url')
  return { code, invite: { hash: digest(code), until: Date.now() + INVITE_TTL } }
}

function invited(code: unknown): Member {
  const hash = digest(String(code ?? ''))
  const member = teamActive() ? present().find(item => item.invite?.hash === hash && item.invite.until > Date.now()) : undefined
  if (!member) throw refuse(401, 'team.badInvite')
  return member
}

/** À qui s'adresse ce lien : l'interface l'affiche avant de demander un mot de passe. */
export const readInvite = (code: unknown) => (({ name, email }) => ({ name, email }))(invited(code))

/** La personne choisit son mot de passe ; le lien ne sert plus. Il ne dispense pas du code du téléphone. */
export async function acceptInvite(code: unknown, value: unknown): Promise<{ id: string, entry: Entry }> {
  const password = await hashPassword(value)
  // Relu après le calcul : deux envois rapprochés ne servent pas deux fois le même lien.
  const { id } = invited(code)
  failures.delete(id)
  return { id, entry: enter(change(id, { password, invite: null })) }
}

// ───────────── Gestion de l'équipe ─────────────

const touch = (id: string): Member => change(id, { seenAt: Date.now() })

function change(id: string, patch: Partial<Member>): Member {
  update(team => ({ ...team, members: team.members.map(member => (member.id === id ? { ...member, ...patch } : member)) }))
  return findMember(id)!
}

function cleanName(value: unknown): string {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!name) fail('team.nameRequired')
  return name
}

function checkedEmail(value: unknown, except = ''): string {
  const email = cleanEmail(value)
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 200) fail('team.emailInvalid')
  if (present().some(member => member.email === email && member.id !== except)) fail('team.emailTaken')
  return email
}

/** Rôle et business d'une personne ; un administrateur a toujours accès à tout. */
function cleanAccess(input: Record<string, unknown>, known: string[]): Pick<Member, 'role' | 'businesses'> {
  if (!isRole(input.role)) fail('team.unknownRole')
  if (input.role === 'admin' || input.businesses === null) return { role: input.role as Role, businesses: null }
  const businesses = (Array.isArray(input.businesses) ? input.businesses.map(String) : []).filter(id => known.includes(id))
  if (!businesses.length) fail('team.businessRequired')
  return { role: input.role as Role, businesses }
}

const blank = { locale: '', invite: null, removed: false, owner: false, password: '', second: null }

/** Active le mode équipe : le compte créé est celui du propriétaire, qui peut tout faire. */
export async function activateTeam(input: Record<string, unknown>): Promise<Member> {
  if (teamActive()) fail('team.alreadyActive')
  const name = cleanName(input.name)
  const email = checkedEmail(input.email)
  const password = await hashPassword(input.password)
  if (teamActive()) fail('team.alreadyActive')
  // Équipe déjà activée autrefois : le propriétaire garde son identifiant, donc son historique.
  const id = store.load().members.find(member => member.owner)?.id ?? crypto.randomUUID()
  const owner: Member = { ...blank, id, name, email, password, role: 'admin', businesses: null, owner: true, mcp: '', createdAt: Date.now(), seenAt: Date.now() }
  update(team => ({ ...team, active: true, address: '', required: false, members: [owner, ...team.members.filter(member => member.id !== id)] }))
  return owner
}

const tombstone = (member: Member): Member => ({ ...member, ...blank, owner: member.owner, email: '', businesses: [], mcp: '', removed: true })

/** Comptes de l'équipe, dans l'ordre où une licence les couvre : le propriétaire, puis les plus anciens. */
export const seats = (): string[] => (teamActive() ? present().sort((a, b) => Number(b.owner) - Number(a.owner) || a.createdAt - b.createdAt).map(member => member.id) : [])

/** Retour au mode sans compte : seuls les noms restent, pour le journal. */
export function deactivateTeam(): void {
  update(team => ({ active: false, address: '', required: false, members: team.members.map(tombstone) }))
}

/** Adresse publique saisie, réduite à « https://nom » ; vide si rien n'est indiqué. */
export function httpsAddress(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  let url: URL | null = null
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  }
  catch { /* signalé ci-dessous */ }
  if (!url || !url.hostname || url.username || url.pathname !== '/') return fail('team.addressInvalid')
  // Sans chiffrement, mots de passe, sessions et codes circuleraient en clair sur le réseau.
  if (url.protocol !== 'https:') return fail('team.addressHttps')
  return url.origin
}

export function setTeamAddress(value: unknown): void {
  const address = httpsAddress(value)
  // Cette adresse-là n'ouvre que la page de relecture : l'équipe n'y trouverait rien.
  if (address && address === reviewAddress()) return fail('reviews.addressTaken')
  update(team => ({ ...team, address }))
}

export function addMember(input: Record<string, unknown>, known: string[]): { member: ReturnType<typeof memberView>, code: string } {
  const access = cleanAccess(input, known)
  const { code, invite } = newInvite()
  const member: Member = { ...blank, id: crypto.randomUUID(), name: cleanName(input.name), email: checkedEmail(input.email), ...access, invite, mcp: newSalt(), createdAt: Date.now(), seenAt: 0 }
  update(team => ({ ...team, members: [...team.members, member] }))
  return { member: memberView(member), code }
}

/** Une autre personne que soi et que le propriétaire : personne ne peut se retirer ses droits par erreur. */
function editable(id: string, by: string): Member {
  const member = findMember(id)
  if (!member) throw refuse(404, 'errors.notFound')
  if (member.owner) fail('team.ownerLocked')
  if (member.id === by) fail('team.selfLocked')
  return member
}

export function updateMember(id: string, input: Record<string, unknown>, known: string[], by: string) {
  editable(id, by)
  return memberView(change(id, { name: cleanName(input.name), email: checkedEmail(input.email, id), ...cleanAccess(input, known) }))
}

/** Nouveau lien : première connexion, ou mot de passe oublié. L'ancien mot de passe reste valable jusqu'à son usage. */
export function inviteAgain(id: string, by: string): string {
  editable(id, by)
  const { code, invite } = newInvite()
  change(id, { invite })
  return code
}

export function removeMember(id: string, by: string): string {
  const { name } = editable(id, by)
  update(team => ({ ...team, members: team.members.map(member => (member.id === id ? tombstone(member) : member)) }))
  return name
}

export function updateSelf(id: string, input: { name?: unknown, locale?: string }): void {
  change(id, { ...(input.name !== undefined ? { name: cleanName(input.name) } : {}), ...(input.locale ? { locale: input.locale } : {}) })
}

export const renewMemberToken = (id: string): Member => change(id, { mcp: newSalt() })

/** Ce que l'interface doit savoir de la personne connectée. */
export function me(person: Person | null) {
  const { id, name, role, owner, businesses, limited } = person ?? SOLO
  return { id, name, role, owner, all: businesses === null, email: id ? findMember(id)?.email ?? '' : '', limited: Boolean(limited) }
}
