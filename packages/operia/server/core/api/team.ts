import { createError, getRequestHeader, type H3Event } from 'h3'
import { accessView, closeOtherSessions, closeSessionsOf, isLocalHost, isTrusted, renewSession, restartSessions } from '../access'
import { emit } from '../bus'
import { db } from '../db'
import { t } from '../i18n'
import { requireFeature, requireSeat } from '../license'
import { currentPerson } from '../person'
import { activateTeam, addMember, changePassword, confirmSecond, deactivateTeam, disableSecond, findMember, inviteAgain, me, personOfMember, removeMember, renewRecovery, requireSecond, resetSecond, secondView, setTeamAddress, startSecond, teamActive, teamView, updateMember, updateSelf } from '../team'
import { h, type Router } from './helpers'

const businessIds = async () => (await db().business.findMany({ select: { id: true } })).map(business => business.id)
const self = () => currentPerson()!
const noted = (type: string, payload: Record<string, unknown> = {}) => emit(type, payload, { actor: 'user' })

/** Mode équipe (administrateurs) et compte de la personne connectée. */
export function registerTeam(r: Router): void {
  r.get('/team', h(async () => ({
    ...teamView(),
    // Arrivées, départs, rôles et connexions : ce journal n'appartient à aucun business.
    events: await db().eventLog.findMany({ where: { type: { startsWith: 'team.' } }, orderBy: { createdAt: 'desc' }, take: 50 }),
  })))

  // Activation : crée le compte du propriétaire et déconnecte les autres navigateurs.
  r.post('/team', h(async ({ event, body }) => {
    await requireFeature('team')
    const owner = await activateTeam(body)
    restartSessions(event, owner.id)
    await emit('team.activated', {}, { actor: `user:${owner.id}` })
    return { ...teamView(), me: me(personOfMember(owner)) }
  }))

  r.delete('/team', h(async ({ event }) => {
    if (!teamActive()) return teamView()
    if (!self().owner) throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: t('team.ownerOnly') })
    // Sans compte, seul un navigateur de cet ordinateur garde l'accès : on ne se met pas dehors.
    if (!isLocalHost(getRequestHeader(event, 'host') ?? '')) throw createError({ statusCode: 400, message: t('team.localToLeave') })
    await noted('team.deactivated')
    deactivateTeam()
    restartSessions(event)
    return teamView()
  }))

  r.put('/team/address', h(async ({ body }) => {
    setTeamAddress(body.address)
    await noted('team.address', { address: teamView().address })
    return teamView()
  }))

  r.put('/team/two-factor', h(async ({ body }) => {
    const required = body.required === true
    if (required !== teamView().required) {
      requireSecond(required, self().id)
      await noted(required ? 'team.two_factor_required' : 'team.two_factor_optional')
    }
    return teamView()
  }))

  // Le code d'invitation n'est renvoyé qu'ici : il n'en reste ensuite qu'une empreinte.
  r.post('/team/members', h(async ({ body }) => {
    await requireSeat()
    const result = addMember(body, await businessIds())
    await noted('team.member_added', { name: result.member.name, role: result.member.role })
    return result
  }))

  r.patch('/team/members/:id', h(async ({ param, body }) => {
    const member = updateMember(param('id'), body, await businessIds(), self().id)
    await noted('team.member_updated', { name: member.name, role: member.role })
    return member
  }))

  r.post('/team/members/:id/invite', h(async ({ param }) => ({ code: inviteAgain(param('id'), self().id) })))

  r.delete('/team/members/:id', h(async ({ param }) => {
    const name = removeMember(param('id'), self().id)
    closeSessionsOf(param('id'))
    await noted('team.member_removed', { name })
    return teamView()
  }))

  // Téléphone perdu : ses navigateurs sont déconnectés, au cas où ils le seraient aussi.
  r.delete('/team/members/:id/two-factor', h(async ({ param }) => {
    const name = resetSecond(param('id'), self().id)
    closeSessionsOf(param('id'))
    await noted('team.two_factor_reset', { name })
    return teamView()
  }))

  // ───────────── Son propre compte ─────────────

  r.patch('/me', h(({ body }) => {
    if (!self().id) return me(self())
    updateSelf(self().id, { name: body.name })
    return me(personOfMember(findMember(self().id)!))
  }))

  // Les autres navigateurs de cette personne sont déconnectés avec l'ancien mot de passe.
  r.post('/me/password', h(async ({ event, body }) => {
    await changePassword(self().id, body.current, body.password, isTrusted(event))
    renewSession(event, self().id)
    await noted('team.password_changed')
    return accessView(self())
  }))

  // Double authentification. La clé et les codes de secours ne sont renvoyés qu'à leur création.
  const second = (event: H3Event) => ({ ...secondView(self().id), trusted: isTrusted(event) })
  r.get('/me/two-factor', h(({ event }) => second(event)))
  r.post('/me/two-factor/setup', h(({ event, body }) => startSecond(self().id, body, isTrusted(event))))
  r.post('/me/two-factor', h(async ({ event, body }) => {
    const changed = secondView(self().id).active
    const recovery = confirmSecond(self().id, body.ticket, body.code)
    closeOtherSessions(event)
    await noted(changed ? 'team.two_factor_changed' : 'team.two_factor_on')
    return { ...second(event), recovery }
  }))
  r.post('/me/two-factor/recovery', h(async ({ event, body }) => {
    const recovery = await renewRecovery(self().id, body, isTrusted(event))
    await noted('team.recovery_renewed')
    return { ...second(event), recovery }
  }))
  r.post('/me/two-factor/disable', h(async ({ event, body }) => {
    await disableSecond(self().id, body, isTrusted(event))
    await noted('team.two_factor_off')
    return second(event)
  }))
}
