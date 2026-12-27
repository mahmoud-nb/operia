import crypto from 'node:crypto'
import { encode } from 'uqr'
import { masterKey } from './crypto'

// Double authentification : codes à six chiffres d'une application du téléphone (TOTP,
// RFC 6238) et codes de secours. Calculs seulement ; les comptes sont dans team.ts.
// Tout se passe ici et dans le téléphone : aucun service extérieur, aucun SMS.

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const PERIOD = 30
/** Une période d'écart de chaque côté : horloges un peu décalées, code recopié trop lentement. */
const DRIFT = 1

export function newSecret(): string {
  let bits = ''
  for (const byte of crypto.randomBytes(20)) bits += byte.toString(2).padStart(8, '0')
  return bits.replace(/.{5}/g, group => BASE32[Number.parseInt(group, 2)]!)
}

function keyOf(secret: string): Buffer {
  const bits = [...secret].map(char => BASE32.indexOf(char).toString(2).padStart(5, '0')).join('')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)))
}

function codeAt(key: Buffer, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const hash = crypto.createHmac('sha1', key).update(counter).digest()
  const offset = hash[19]! & 15
  return String((hash.readUInt32BE(offset) & 0x7FFFFFFF) % 1_000_000).padStart(6, '0')
}

/** Saisie nettoyée : espaces et tirets retirés, chiffres arabes acceptés. */
export function cleanCode(value: unknown): string {
  return String(value ?? '').slice(0, 40).replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660)).toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Période à laquelle correspond ce code, ou null. Un secret illisible n'accepte aucun code. */
export function periodOf(secret: string, code: string): number | null {
  if (!secret || !/^\d{6}$/.test(code)) return null
  const key = keyOf(secret)
  const now = Math.floor(Date.now() / 1000 / PERIOD)
  let found: number | null = null
  for (let step = now - DRIFT; step <= now + DRIFT; step++) {
    if (crypto.timingSafeEqual(Buffer.from(codeAt(key, step)), Buffer.from(code))) found = step
  }
  return found
}

/** Ce que le téléphone doit enregistrer : à scanner, ou à recopier. */
export function enrolment(email: string, secret: string): { secret: string, qr: { size: number, path: string } } {
  const { data, size } = encode(`otpauth://totp/Operia:${encodeURIComponent(email)}?secret=${secret}&issuer=Operia&algorithm=SHA1&digits=6&period=${PERIOD}`, { ecc: 'M', border: 2 })
  const path = data.map((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('')
  return { secret, qr: { size, path } }
}

// ───────────── Codes de secours ─────────────

// Sans 0, 1, l ni o, que l'on confond en les recopiant.
const READABLE = '23456789abcdefghijkmnpqrstuvwxyz'

export const newRecoveryCodes = (): string[] => Array.from({ length: 10 }, () => {
  const code = [...crypto.randomBytes(10)].map(byte => READABLE[byte & 31]).join('')
  return `${code.slice(0, 5)}-${code.slice(5)}`
})

/** Empreinte liée à la clé du workspace : une copie de team.json seule ne permet pas de retrouver un code. */
export const recoveryHash = (user: string, code: string): string => crypto.createHmac('sha256', masterKey()).update(`recovery:${user}:${cleanCode(code)}`).digest('hex')
