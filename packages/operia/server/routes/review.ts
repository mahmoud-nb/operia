import crypto from 'node:crypto'
import { defineEventHandler, getRequestHeader, isError, readBody, setResponseHeaders, setResponseStatus } from 'h3'
import { isLocalHost } from '../core/access'
import { boot } from '../core/boot'
import { tl } from '../core/i18n'
import { reviewPage } from '../core/review-page'
import { answerReview, browserLocale, openReview } from '../core/reviews'
import { maintenance } from '../core/transfer'

// Page de relecture d'un client (voir server/core/reviews.ts) : la seule d'Operia qui
// réponde sans compte. GET renvoie une page vide de toute donnée ; POST exige le code du
// lien, dans le corps de la demande. Rien ici ne lit ni n'ouvre de session.

/** Un code, une réponse et un commentaire : tout ce qui dépasse n'est pas une réponse. */
const MAX_BODY = 16_384

export default defineEventHandler(async (event) => {
  const nonce = crypto.randomBytes(16).toString('base64')
  setResponseHeaders(event, {
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex, nofollow',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
  })
  const local = isLocalHost(getRequestHeader(event, 'host') ?? '')
  if (event.method === 'GET' || event.method === 'HEAD') {
    setResponseHeaders(event, { 'content-type': 'text/html; charset=utf-8' })
    return reviewPage(nonce, local)
  }

  const lang = browserLocale(getRequestHeader(event, 'accept-language'))
  const refused = (status: number, error: string) => {
    setResponseStatus(event, status)
    return { error }
  }
  if (event.method !== 'POST') return refused(405, 'Method not allowed.')
  const size = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isInteger(size) || size <= 0 || size > MAX_BODY) return refused(413, tl(lang, 'reviews.page.unknown'))
  if (maintenance()) return refused(503, tl(lang, 'reviews.page.unavailable'))
  try {
    await boot()
    const body = await readBody(event).catch(() => null)
    const input = body && typeof body === 'object' ? body as Record<string, unknown> : {}
    return input.answer === undefined ? await openReview(input.code, lang, local) : await answerReview(input, lang, local)
  }
  catch (error) {
    if (isError(error) && error.statusCode < 500) return refused(error.statusCode, error.message)
    // Le détail reste dans le journal du serveur : cette page est publique.
    console.error('[review]', error)
    return refused(503, tl(lang, 'reviews.page.unavailable'))
  }
})
