import crypto from 'node:crypto'
import path from 'node:path'
import { promisify } from 'node:util'
import { createError } from 'h3'
import { fail, t } from './i18n'
import { jsonFile } from './json-file'
import { dataDir } from './paths'
import { SOLO, isRole, type Person, type Role } from './person'
import { reviewAddress } from './review-address'

// Mode équipe : les comptes, leurs rôles et les business que chacun peut ouvrir.
// Tant qu'il n'est pas activé, Operia reste sans compte ni mot de passe.
//
// Les comptes vivent dans un fichier du workspace (data/team.json), à côté de la clé et
// des sessions, et non dans la base : l'accès reste vérifié même si la base est
// injoignable, et suit le workspace quand on change de base. Aucun mot de passe ni lien
// n'y est lisible, seulement leurs empreintes.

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
  /** Sel de son jeton MCP ; celui du propriétaire est dans access.json (« operia mcp » l'affiche). */
  mcp: string
  invite: { hash: string, until: number } | null
  createdAt: number
  seenAt: number
  owner: boolean
  /** Retirée : il ne reste que son nom, pour que le journal reste lisible. */
  removed: boolean
}

interface Team { active: boolean, address: string, members: Member[] }

const store = jsonFile<Team>(() => path.join(dataDir(), 'team.json'), (content) => {
  if (content === null) return { value: { active: false, address: '', members: [] } }
  try {
    const { active, address, members } = JSON.parse(content)
    if (typeof active === 'boolean' && Array.isArray(members)) return { value: { active, address: String(address ?? ''), members } }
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
/** Personnes ayant un accès, pour reconnaître leur jeton MCP. */
export const activeMembers = (): Member[] => (teamActive() ? present().filter(member => member.password) : [])

/** Noms de toutes les personnes, y compris retirées : le journal les cite encore. */
export const people = () => store.load().members.map(({ id, name, owner }) => ({ id, name, owner }))

export const personOfMember = ({ id, name, role, businesses, owner, locale }: Member): Person => ({ id, name, role, businesses: role === 'admin' ? null : businesses, owner, locale })

const memberView = ({ password, invite, mcp, removed, ...member }: Member) => ({
  ...member,
  businesses: member.role === 'admin' ? null : member.businesses,
  state: password ? 'active' : invite && invite.until > Date.now() ? 'invited' : 'expired',
})
export const teamView = () => ({ active: teamActive(), address: store.load().address, members: teamActive() ? present().map(memberView) : [] })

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

export async function signIn(email: unknown, password: unknown): Promise<Member> {
  if (!teamActive()) throw refuse(401, 'team.badLogin')
  const member = await verify(present().find(item => item.email === cleanEmail(email)) ?? null, password, 'team.badLogin')
  touch(member.id)
  return member
}

export function touch(id: string): void {
  update(team => ({ ...team, members: team.members.map(member => (member.id === id ? { ...member, seenAt: Date.now() } : member)) }))
}

export async function changePassword(id: string, current: unknown, next: unknown): Promise<void> {
  const member = findMember(id)
  if (!member) throw refuse(404, 'errors.notFound')
  await verify(member, current, 'team.badPassword').catch((error) => {
    // 401 fermerait la session dans l'interface : ici, seul l'ancien mot de passe est faux.
    if (error?.statusCode === 401) throw refuse(400, 'team.badPassword')
    throw error
  })
  const password = await hashPassword(next)
  change(id, { password })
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

/** La personne choisit son mot de passe ; le lien ne sert plus. */
export async function acceptInvite(code: unknown, value: unknown): Promise<Member> {
  const password = await hashPassword(value)
  // Relu après le calcul : deux envois rapprochés ne servent pas deux fois le même lien.
  const { id } = invited(code)
  failures.delete(id)
  return change(id, { password, invite: null, seenAt: Date.now() })
}

// ───────────── Gestion de l'équipe ─────────────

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

const blank = { locale: '', invite: null, removed: false, owner: false, password: '' }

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
  update(team => ({ ...team, active: true, address: '', members: [owner, ...team.members.filter(member => member.id !== id)] }))
  return owner
}

const tombstone = (member: Member): Member => ({ ...member, ...blank, owner: member.owner, email: '', businesses: [], mcp: '', removed: true })

/** Retour au mode sans compte : seuls les noms restent, pour le journal. */
export function deactivateTeam(): void {
  update(team => ({ active: false, address: '', members: team.members.map(tombstone) }))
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
  const { id, name, role, owner, businesses } = person ?? SOLO
  return { id, name, role, owner, all: businesses === null, email: id ? findMember(id)?.email ?? '' : '' }
}
