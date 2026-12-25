// Accès à un workspace Operia : ce que la ligne de commande et le serveur calculent
// chacun de leur côté, à partir de la clé du workspace (data/.secret). Rien n'est
// transmis entre eux, et aucun mot de passe n'est à retenir.
//
//   lien d'ouverture   code signé, valable cinq minutes et une seule fois : il fait
//                      reconnaître un navigateur, qui peut alors tout faire
//   jeton MCP          pour un assistant externe : il prépare, il ne valide jamais
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const LAUNCH_TTL = 5 * 60_000

const sign = (key, label) => crypto.createHmac('sha256', key).update(`operia:${label}`).digest('base64url')

/** Comparaison à durée constante. */
export function same(a, b) {
  const [x, y] = [a, b].map(value => crypto.createHash('sha256').update(String(value)).digest())
  return crypto.timingSafeEqual(x, y)
}

/** Repère public du workspace : distingue deux Operia ouverts sur la même machine. */
export const workspaceId = key => crypto.createHmac('sha256', key).update('operia:workspace').digest('hex').slice(0, 12)

export function createLaunchCode(key, now = Date.now()) {
  const body = `${now.toString(36)}.${crypto.randomBytes(12).toString('base64url')}`
  return `${body}.${sign(key, `launch:${body}`)}`
}

/** Heure de création d'un code bien signé, sinon null. La péremption et l'usage unique reviennent au serveur. */
export function readLaunchCode(key, code) {
  const [at, nonce, signature, ...rest] = String(code ?? '').split('.')
  if (!at || !nonce || !signature || rest.length || !same(signature, sign(key, `launch:${at}.${nonce}`))) return null
  return Number.parseInt(at, 36)
}

export const mcpToken = (key, salt) => `operia_${sign(key, `mcp:${salt}`)}`

export const secretFile = home => path.join(home, 'data', '.secret')
export const accessFile = home => path.join(home, 'data', 'access.json')

/** Clé du workspace, ou null s'il n'a jamais été démarré. */
export function readKey(home) {
  try {
    return Buffer.from(fs.readFileSync(secretFile(home), 'utf8').trim(), 'hex')
  }
  catch {
    return null
  }
}

/** Jeton MCP du workspace, ou '' s'il n'a jamais été démarré. */
export function readMcpToken(home) {
  const key = readKey(home)
  try {
    const { mcp } = JSON.parse(fs.readFileSync(accessFile(home), 'utf8'))
    return key && mcp ? mcpToken(key, mcp) : ''
  }
  catch {
    return ''
  }
}
