import { createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'

// Clé de licence d'Operia : un jeton signé (JWS compact, Ed25519), vérifié ici, hors ligne,
// avec la clé publique ci-dessous. Operia ne contacte personne pour la vérifier.
//
// Seul l'éditeur a la clé privée ; elle signe avec l'outil d'émission, dont ce fichier suit
// le format. Aucune variable d'environnement ne peut ajouter une clé publique : sinon
// chacun signerait sa propre licence. Rotation : ajouter la nouvelle clé et garder
// l'ancienne tant que des licences signées par elle sont en cours.

const PUBLIC_KEYS = [
  { kid: 'surge-up-2026-1', x: 'q5lYJqUDyi2pYWDsL3mEm790DC5vgFYLAjrwsqEYigI' },
  { kid: 'surge-up-2027-1', x: 'yEFSIgZVK2ZB9xgi5a_RyVn3lPTZkZO740HT-CEIaGQ' },
]
const TYPE = 'operia-license'
const DAY = 86_400_000
/** Rappel avant l'échéance, puis délai de grâce après elle. */
export const WARNING_DAYS = 30
export const GRACE_DAYS = 30

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
const seconds = z.number().int().nonnegative()
/** Nombre couvert ; null = sans limite. */
const count = z.number().int().positive().nullable()

// Une offre ou une fonction inconnue de cette version reste lisible : elle est ignorée.
const payloadSchema = z.object({
  v: z.literal(1),
  iss: z.literal('surge-up'),
  aud: z.literal('operia'),
  jti: z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/),
  licensee: z.object({ name: z.string().trim().min(1).max(200), country: z.string().regex(/^[A-Z]{2}$/).optional() }),
  plan: slug,
  features: z.array(slug).max(50),
  businesses: count,
  users: count,
  iat: seconds,
  nbf: seconds,
  exp: seconds,
  support: seconds,
}).refine(value => value.exp > value.nbf)

export type LicensePayload = z.infer<typeof payloadSchema>
/** Raison d'un refus, expliquée par `license.reasons.*`. */
export type InvalidReason = 'malformed' | 'product' | 'unknownKey' | 'signature' | 'version' | 'payload'
export type Verification = { ok: true, payload: LicensePayload } | { ok: false, reason: InvalidReason }
export type TermState = 'pending' | 'valid' | 'expiring' | 'grace' | 'expired'

/** Licence collée ou lue dans un fichier : un e-mail a pu la couper en plusieurs lignes. */
export const normalizeToken = (input: string): string => input.replace(/\s+/g, '')

function decode(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  }
  catch {
    return null
  }
}

/** Le contenu n'est lu qu'une fois la signature vérifiée. Les dates se jugent à part (`termOf`). */
export function verifyLicense(input: string): Verification {
  const parts = normalizeToken(input).split('.')
  if (parts.length !== 3 || !parts.every(part => /^[\w-]+$/.test(part))) return { ok: false, reason: 'malformed' }
  const [head, body, signature] = parts as [string, string, string]
  const header = decode(head)
  if (!header || header.alg !== 'EdDSA') return { ok: false, reason: 'malformed' }
  if (header.typ !== TYPE) return { ok: false, reason: 'product' }
  const key = PUBLIC_KEYS.find(({ kid }) => kid === header.kid)
  if (!key) return { ok: false, reason: 'unknownKey' }

  const publicKey = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: key.x }, format: 'jwk' })
  if (!verify(null, Buffer.from(`${head}.${body}`), publicKey, Buffer.from(signature, 'base64url'))) return { ok: false, reason: 'signature' }

  const payload = decode(body)
  if (typeof payload?.v === 'number' && payload.v > 1) return { ok: false, reason: 'version' }
  if (payload?.aud !== 'operia') return { ok: false, reason: 'product' }
  const parsed = payloadSchema.safeParse(payload)
  return parsed.success ? { ok: true, payload: parsed.data } : { ok: false, reason: 'payload' }
}

export const graceEnd = (payload: LicensePayload): number => payload.exp * 1000 + GRACE_DAYS * DAY

export function termOf(payload: LicensePayload, now = Date.now()): TermState {
  const end = payload.exp * 1000
  if (now < payload.nbf * 1000) return 'pending'
  if (now < end) return end - now <= WARNING_DAYS * DAY ? 'expiring' : 'valid'
  return now <= graceEnd(payload) ? 'grace' : 'expired'
}
