import path from 'node:path'
import { createError } from 'h3'
import { db } from './db'
import { hasRealProvider } from './gateway'
import { fail, intlOf, t, uiLocale } from './i18n'
import { jsonFile } from './json-file'
import { graceEnd, normalizeToken, termOf, verifyLicense, type InvalidReason, type LicensePayload, type TermState } from './license-token'
import { dataDir } from './paths'
import { canSee } from './person'
import { demoBusinesses } from './simulation/state'
import { seats } from './team'

// Licence commerciale : ce qu'elle ouvre, et ce qui reste gratuit.
//
//   Sans licence   un business et une personne, avec tous les agents
//   Pro            + les fonctions « pro » de FEATURES, pour plusieurs business
//   Agence         + les fonctions « agency », pour plusieurs personnes
//
//  - Rien n'est limité en simulation : l'essai est gratuit et complet, démonstration comprise.
//  - Aucune donnée n'est jamais bloquée. Au-delà du nombre couvert, un business reste
//    consultable, mais ses agents ne travaillent plus ; un compte passe en lecture seule.
//  - Après l'échéance, tout continue pendant 30 jours.
//  - Un plafond de dépense déjà fixé reste appliqué, avec ou sans licence.
//
// La licence vit dans un fichier du workspace (data/license.json), et non dans la base : elle
// suit l'installation quand on change de base. OPERIA_LICENSE, si elle est définie, l'emporte.

/** Fonctions sous licence, et première offre qui les contient. Listées aussi dans le guide « Licence et offres ». */
export const FEATURES = {
  'results': 'pro',
  'budget': 'pro',
  'pdf': 'pro',
  'shared-routines': 'pro',
  'team': 'agency',
  'reviews': 'agency',
  'brand': 'agency',
} as const
export type Feature = keyof typeof FEATURES
const FEATURE_IDS = Object.keys(FEATURES) as Feature[]

const FREE = { businesses: 1, users: 1 }
/** Licences gardées : celle en cours, et un renouvellement qui commence plus tard. */
const MAX_TOKENS = 5

interface Stored { tokens: string[], /** Business choisis quand la licence ne les couvre pas tous. */ businesses: string[] }
const strings = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])
const store = jsonFile<Stored>(() => path.join(dataDir(), 'license.json'), (content) => {
  try {
    const { tokens, businesses } = JSON.parse(content ?? '{}')
    return { value: { tokens: strings(tokens), businesses: strings(businesses) } }
  }
  catch {
    // Illisible : comme sans licence. Il suffit de l'installer de nouveau.
    return { value: { tokens: [], businesses: [] } }
  }
})

const fromEnv = () => normalizeToken(process.env.OPERIA_LICENSE ?? '')

// ───────────── Licence en vigueur ─────────────

export type LicenseState = 'none' | 'invalid' | TermState
interface Current {
  state: LicenseState
  reason: InvalidReason | null
  license: LicensePayload | null
  /** Licence déjà installée qui prendra la suite. */
  next: LicensePayload | null
}

const RANK: Record<TermState, number> = { valid: 0, expiring: 0, grace: 1, pending: 2, expired: 3 }

function current(): Current {
  const checks = (fromEnv() ? [fromEnv()] : store.load().tokens).map(verifyLicense)
  const known = checks.flatMap(check => (check.ok ? [{ license: check.payload, state: termOf(check.payload) }] : []))
    // La plus utile d'abord ; à égalité, la dernière émise (passage de Pro à Agence).
    .sort((a, b) => RANK[a.state] - RANK[b.state] || b.license.iat - a.license.iat)
  const [best, ...others] = known
  if (!best) return { state: checks.length ? 'invalid' : 'none', reason: checks.flatMap(check => (check.ok ? [] : [check.reason]))[0] ?? null, license: null, next: null }
  const next = others.filter(({ state }) => state === 'pending').sort((a, b) => a.license.nbf - b.license.nbf)[0]
  return { ...best, reason: null, next: next?.license ?? null }
}

const isActive = (state: LicenseState): boolean => ['valid', 'expiring', 'grace'].includes(state)

/**
 * Les limites ne s'appliquent qu'en production : pas en simulation, ni quand Operia tourne depuis
 * son code source (« pnpm dev »), sauf si OPERIA_LICENSE_ENFORCE=1 le demande pour les essayer.
 */
const fromSource = () => import.meta.dev && process.env.OPERIA_LICENSE_ENFORCE !== '1'
const enforced = async (): Promise<boolean> => !fromSource() && await hasRealProvider()

interface Terms { enforced: boolean, features: Feature[], businesses: number | null, users: number | null }

/** Ce qui est permis maintenant ; null = sans limite. */
async function terms(): Promise<Terms> {
  if (!(await enforced())) return { enforced: false, features: FEATURE_IDS, businesses: null, users: null }
  const { state, license } = current()
  if (!license || !isActive(state)) return { enforced: true, features: [], ...FREE }
  const features = FEATURE_IDS.filter(id => license.features.includes(id))
  return { enforced: true, features, businesses: license.businesses, users: features.includes('team') ? license.users : FREE.users }
}

// ───────────── Fonctions ─────────────

export const hasFeature = async (feature: Feature): Promise<boolean> => (await terms()).features.includes(feature)

/** 402 et non 403 : la personne a le droit de le faire, c'est la licence qui manque. */
const required = (message: string) => createError({ statusCode: 402, statusMessage: 'Payment Required', message })

/** Pourquoi une fonction est refusée : jamais achetée, ou licence arrivée à échéance. */
export function featureRefusal(feature: Feature): string {
  return t(current().state === 'expired' ? 'license.featureExpired' : `license.feature.${FEATURES[feature]}`, { feature: t(`license.features.${feature}`) })
}

export async function requireFeature(feature: Feature): Promise<void> {
  if (!(await hasFeature(feature))) throw required(featureRefusal(feature))
}

// ───────────── Business ─────────────

/**
 * Business et couverture : ceux que l'utilisateur a choisis, puis les plus anciens, dans la limite de
 * la licence. Une démonstration ne compte pas et passe après les autres.
 */
async function coverage(limit: number | null) {
  const [rows, demos] = await Promise.all([
    db().business.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, name: true } }),
    demoBusinesses(),
  ])
  const chosen = store.load().businesses
  const rank = (id: string) => (chosen.includes(id) ? 0 : demos.has(id) ? 2 : 1)
  const covered = new Set([...rows].sort((a, b) => rank(a.id) - rank(b.id)).slice(0, limit ?? undefined).map(row => row.id))
  return {
    /** Nombre de business qui comptent dans la limite. */
    used: rows.filter(row => !demos.has(row.id)).length,
    items: rows.map(row => ({ ...row, demo: demos.has(row.id), covered: covered.has(row.id) })),
  }
}

/** Raison pour laquelle les agents ne travaillent pas pour ce business ; chaîne vide s'ils le peuvent. */
export async function licenseBlock(businessId: string): Promise<string> {
  const { businesses: limit } = await terms()
  if (limit === null) return ''
  const item = (await coverage(limit)).items.find(({ id }) => id === businessId)
  return !item || item.covered ? '' : t(limit === 1 ? 'license.businessBlockedOne' : 'license.businessBlocked', { name: item.name, n: limit })
}

/** Avant de créer un business : la licence en couvre-t-elle un de plus ? */
export async function requireBusinessSlot(): Promise<void> {
  const { businesses: limit } = await terms()
  if (limit === null || (await coverage(limit)).used < limit) return
  throw required(t(limit === 1 ? 'license.businessLimitOne' : 'license.businessLimit', { n: limit }))
}

/** Choix des business couverts, quand la licence ne les couvre pas tous. */
export async function chooseBusinesses(input: unknown): Promise<void> {
  const { businesses: limit } = await terms()
  const known = (await coverage(limit)).items.map(({ id }) => id)
  const ids = [...new Set(strings(input))].filter(id => known.includes(id))
  if (limit !== null && ids.length > limit) fail('license.tooManyChosen', { n: limit })
  store.save({ ...store.load(), businesses: ids })
}

// ───────────── Comptes ─────────────

/** Avant d'inviter quelqu'un : la licence couvre-t-elle un compte de plus ? Le propriétaire compte pour un. */
export async function requireSeat(): Promise<void> {
  await requireFeature('team')
  const { users: limit } = await terms()
  if (limit !== null && seats().length >= limit) throw required(t('license.userLimit', { n: limit }))
}

/** Compte couvert : le propriétaire toujours, puis les plus anciens. Les autres passent en lecture seule. */
export async function hasSeat(id: string): Promise<boolean> {
  const { users: limit } = await terms()
  return limit === null || seats().slice(0, limit).includes(id)
}

// ───────────── Installation ─────────────

const dateLabel = (at: number) => new Date(at).toLocaleDateString(intlOf(uiLocale()), { day: 'numeric', month: 'long', year: 'numeric' })

/** Vérifie et enregistre une licence. Une licence pas encore commencée attend son tour à côté de l'actuelle. */
export function installLicense(input: unknown): LicensePayload {
  if (fromEnv()) fail('license.fromEnv')
  const token = normalizeToken(String(input ?? '').slice(0, 20_000))
  if (!token) fail('license.empty')
  const check = verifyLicense(token)
  if (!check.ok) return fail(`license.reasons.${check.reason}`)
  const { payload } = check
  if (termOf(payload) === 'expired') fail('license.alreadyExpired', { id: payload.jti, date: dateLabel(payload.exp * 1000) })
  const others = store.load().tokens.filter((other) => {
    const known = verifyLicense(other)
    return known.ok && known.payload.jti !== payload.jti && termOf(known.payload) !== 'expired'
  })
  store.save({ ...store.load(), tokens: [token, ...others].slice(0, MAX_TOKENS) })
  return payload
}

export function removeLicense(): void {
  if (fromEnv()) fail('license.fromEnv')
  store.save({ ...store.load(), tokens: [] })
}

// ───────────── Affichage ─────────────

/** Pour toute l'interface : ce qui est ouvert, et l'échéance s'il faut la rappeler. */
export async function licenseSummary() {
  const [{ enforced, features, businesses, users }, { state, license, next }] = [await terms(), current()]
  const { used, items } = await coverage(businesses)
  return {
    enforced,
    features,
    businesses,
    users,
    used,
    /** Business consultables, mais dont les agents ne travaillent plus. */
    uncovered: items.filter(item => !item.covered && canSee(item.id)).map(item => item.id),
    // Un renouvellement déjà installé prend la suite : rien à rappeler.
    state: enforced && !(next && state !== 'expired') ? state : 'none' as LicenseState,
    expiresAt: license ? license.exp * 1000 : null,
    graceEndsAt: license ? graceEnd(license) : null,
  }
}

const details = (license: LicensePayload) => ({
  id: license.jti,
  licensee: license.licensee,
  plan: license.plan,
  businesses: license.businesses,
  users: license.users,
  startsAt: license.nbf * 1000,
  expiresAt: license.exp * 1000,
  graceEndsAt: graceEnd(license),
  supportEndsAt: license.support * 1000,
})

/** Réglages › Licence. */
export async function licenseView() {
  const { state, reason, license, next } = current()
  const open = await terms()
  return {
    state,
    reason: reason ? t(`license.reasons.${reason}`) : '',
    env: Boolean(fromEnv()),
    license: license ? details(license) : null,
    next: next ? details(next) : null,
    enforced: open.enforced,
    /** Pourquoi rien n'est limité, quand c'est le cas. */
    free: open.enforced ? '' : fromSource() ? 'source' : 'simulation',
    limits: { businesses: open.businesses, users: open.users },
    accounts: seats().length,
    features: FEATURE_IDS.map(id => ({ id, plan: FEATURES[id], included: Boolean(license && isActive(state) && license.features.includes(id)) })),
    ...(await coverage(open.businesses)),
  }
}
