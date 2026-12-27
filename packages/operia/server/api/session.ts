import { createError, defineEventHandler, getRequestHeader, readBody } from 'h3'
import { closeSessionsOf, currentWorkspace, endSession, isLocalHost, openCommand, openSession, personOf, startSession } from '../core/access'
import { emit } from '../core/bus'
import { t, uiLocale } from '../core/i18n'
import { asPerson } from '../core/person'
import { acceptInvite, finishSignIn, personOfMember, readInvite, signIn, teamActive, type Entry } from '../core/team'

// Seule route de l'API ouverte à un navigateur pas encore reconnu : elle dit s'il l'est et
// lui ouvre une session. Elle ne montre aucune donnée. Trois façons d'entrer :
//   { code }              lien d'ouverture, depuis l'ordinateur où Operia est installé ;
//   { email, password }   compte de l'équipe ;
//   { invite, password }  première connexion ; sans mot de passe, dit à qui est l'invitation.
// Avec la double authentification, les deux dernières ne rendent qu'un ticket, à renvoyer
// avec le code du téléphone : { ticket, code }.
export default defineEventHandler(async (event) => {
  const local = isLocalHost(getRequestHeader(event, 'host') ?? '')

  if (event.method === 'POST') {
    const body: Record<string, unknown> = (await readBody(event).catch(() => null)) ?? {}
    const enter = (entry: Entry) => {
      if (entry.step !== 'done') return { signedIn: false, ...entry }
      const { member, recovery, left } = entry
      startSession(event, member.id)
      void asPerson(personOfMember(member), async () => {
        if (recovery) await emit('team.two_factor_on', {}, { actor: 'user' })
        if (left !== undefined) await emit('team.recovery_used', { left }, { actor: 'user' })
        await emit('team.signed_in', {}, { actor: 'user' })
      })
      return { signedIn: true, ...(recovery ? { recovery } : {}), ...(left !== undefined ? { left } : {}) }
    }
    if (body.invite !== undefined) {
      if (body.password === undefined) return { invite: readInvite(body.invite) }
      const { id, entry } = await acceptInvite(body.invite, body.password)
      // Nouveau mot de passe : les navigateurs ouverts avec l'ancien sont déconnectés.
      closeSessionsOf(id)
      return enter(entry)
    }
    if (body.ticket !== undefined) return enter(finishSignIn(body.ticket, body.code))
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
