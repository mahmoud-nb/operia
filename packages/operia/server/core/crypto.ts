import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataDir } from './paths'

// Les clés API et secrets de connecteurs sont chiffrés au repos (AES-256-GCM).
// La clé maîtresse vit dans le workspace, hors de la base : une copie de la base
// seule ne révèle aucun secret.

let cached: Buffer | null = null

export function masterKey(): Buffer {
  if (cached) return cached
  const file = path.join(dataDir(), '.secret')
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 })
  }
  cached = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex')
  return cached
}

export function encrypt(plain: string): string {
  if (!plain) return ''
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey(), iv)
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':')
}

export function decrypt(payload: string): string {
  if (!payload) return ''
  const [version, iv, tag, data] = payload.split(':')
  if (version !== 'v1' || !iv || !tag || !data) return ''
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
  }
  catch {
    return ''
  }
}

/** Affichage masqué : on ne renvoie jamais un secret complet à l'interface. */
export function mask(secret: string): string {
  if (!secret) return ''
  return secret.length <= 8 ? '••••' : `${secret.slice(0, 4)}••••${secret.slice(-4)}`
}
