import { createError, defineEventHandler, getRequestHeader, readBody } from 'h3'
import { closeSessionsOf, currentWorkspace, endSession, isLocalHost, openCommand, openSession, personOf, startSession } from '../core/access'
import { emit } from '../core/bus'
import { t, uiLocale } from '../core/i18n'
import { asPerson } from '../core/person'
import { acceptInvite, personOfMember, readInvite, signIn, teamActive, type Member } from '../core/team'

// Seule route de l'API ouverte à un navigateur pas encore reconnu : elle dit s'il l'est et
// lui ouvre une session. Elle ne montre aucune donnée. Trois façons d'entrer :
//   { code }              lien d'ouverture, depuis l'ordinateur où Operia est installé ;
//   { email, password }   compte de l'équipe ;
//   { invite, password }  première connexion ; sans mot de passe, dit à qui est l'invitation.
export default defineEventHandler(async (event) => {
  const local = isLocalHost(getRequestHeader(event, 'host') ?? '')

  if (event.method === 'POST') {
    const body: Record<string, unknown> = (await readBody(event).catch(() => null)) ?? {}
    const enter = (member: Member) => {
      startSession(event, member.id)
      void asPerson(personOfMember(member), () => emit('team.signed_in', {}, { actor: 'user' }))
      return { signedIn: true }
    }
    if (body.invite !== undefined) {
      if (body.password === undefined) return { invite: readInvite(body.invite) }
      const member = await acceptInvite(body.invite, body.password)
      // Nouveau mot de passe : les navigateurs ouverts avec l'ancien sont déconnectés.
      closeSessionsOf(member.id)
      return enter(member)
    }
    if (body.email !== undefined) return enter(await signIn(body.email, body.password))
    if (!local || !openSession(event, body.code)) throw createError({ statusCode: 401, statusMessage: 'Unauthorized', message: t('access.badLink') })
    return { signedIn: true }
  }
  if (event.method === 'DELETE') {
    endSession(event)
    return { signedIn: false }
  }
  if (event.method !== 'GET') throw createError({ statusCode: 405, statusMessage: 'Method Not Allowed' })
  return { signedIn: personOf(event) !== null, workspace: currentWorkspace(), command: openCommand(), locale: uiLocale(), team: teamActive(), local }
})
