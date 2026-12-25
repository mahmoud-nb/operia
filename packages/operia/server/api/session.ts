import { createError, defineEventHandler, readBody } from 'h3'
import { currentWorkspace, isOwner, openCommand, openSession } from '../core/access'
import { t, uiLocale } from '../core/i18n'

// Seule route de l'API ouverte à un navigateur pas encore reconnu : elle dit s'il l'est,
// et échange le code du lien d'ouverture contre une session. Elle ne montre aucune donnée.
export default defineEventHandler(async (event) => {
  if (event.method === 'POST') {
    const { code } = (await readBody(event).catch(() => null)) ?? {}
    if (!openSession(event, code)) throw createError({ statusCode: 401, statusMessage: 'Unauthorized', message: t('access.badLink') })
    return { signedIn: true }
  }
  if (event.method !== 'GET') throw createError({ statusCode: 405, statusMessage: 'Method Not Allowed' })
  return { signedIn: isOwner(event), workspace: currentWorkspace(), command: openCommand(), locale: uiLocale() }
})
