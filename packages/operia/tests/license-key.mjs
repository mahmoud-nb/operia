// Licences de test. La paire de clés est créée à chaque lancement et n'est jamais enregistrée :
// une licence signée ici ne vaut rien ailleurs, et aucune licence réelle ne sert aux tests.
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'

/** Clé publique d'Operia (server/core/license-token.ts) que license-hook.mjs remplace, dans le serveur de test, par celle du lancement. */
export const OFFICIAL_KEY = 'q5lYJqUDyi2pYWDsL3mEm790DC5vgFYLAjrwsqEYigI'
const DAY = 86_400
export const FEATURES = ['results', 'budget', 'pdf', 'shared-routines', 'team', 'reviews', 'brand']

export function testKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return { secret: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), publicKey: publicKey.export({ format: 'jwk' }).x }
}

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')

/**
 * Signe une licence. `from` et `to` : jours avant ou après maintenant. Sans précision, une
 * licence Agence sans limite de nombre, valable un an.
 */
export function licenseToken(secret, { from = -1, to = 365, header = {}, ...payload } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const body = `${encode({ alg: 'EdDSA', typ: 'operia-license', kid: 'surge-up-2026-1', ...header })}.${encode({
    v: 1, iss: 'surge-up', aud: 'operia', jti: 'TEST-0001', licensee: { name: 'Agence de test', country: 'FR' },
    plan: 'agency', features: FEATURES, businesses: null, users: null,
    iat: now, nbf: now + from * DAY, exp: now + to * DAY, support: now + to * DAY, ...payload,
  })}`
  return `${body}.${sign(null, Buffer.from(body), createPrivateKey({ key: Buffer.from(secret, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64url')}`
}
