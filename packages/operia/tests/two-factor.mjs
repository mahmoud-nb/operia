// Double authentification : le mot de passe seul n'ouvre rien, un code ne sert qu'une fois, les
// essais sont comptés, un lien de mot de passe ne la contourne pas ; exigée de l'équipe, elle
// ferme les accès de qui ne l'a pas ; l'ordinateur d'Operia reste le dernier recours du propriétaire.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BASE, mcpHeaders, openSession, origin, rawFetch } from './session.mjs'

const home = process.env.OPERIA_TEST_HOME
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 700)}` : ''}`)
}

// Application d'authentification écrite à part, pour ne pas vérifier Operia avec son propre calcul.
function totp(key, seconds, digits = 6) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(seconds / 30)))
  const hash = crypto.createHmac('sha1', key).update(counter).digest()
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7FFFFFFF) % 10 ** digits).padStart(digits, '0')
}
for (const [time, expected] of [[59, '94287082'], [1111111109, '07081804'], [20000000000, '65353130']]) check(totp(Buffer.from('12345678901234567890'), time, 8) === expected, 'exemples de la RFC 6238 non retrouvés', time)
const decode = secret => Buffer.from([...secret].map(char => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map(byte => Number.parseInt(byte, 2)))
/** Code de la période précédente (-1), en cours (0) ou suivante (1). */
const codeOf = (secret, offset = 0) => totp(decode(secret), Date.now() / 1000 + offset * 30)
/** Les trois codes acceptés à un instant donné doivent le rester pendant l'essai. */
async function freshPeriod(seconds = 12) {
  const left = 30 - (Date.now() / 1000) % 30
  if (left < seconds) await new Promise(resolve => setTimeout(resolve, left * 1000 + 200))
}

function browser(cookie) {
  const send = async (url, method = 'GET', body) => {
    const response = await rawFetch(`${BASE}${url}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
    const data = await response.json().catch(() => null)
    return { status: response.status, data, cookie: response.headers.getSetCookie()[0]?.split(';')[0] }
  }
  const must = async (...args) => {
    const result = await send(...args)
    check(result.status < 300, `${args[1] ?? 'GET'} ${args[0]} refusé`, [result.status, result.data?.message])
    return result.data
  }
  return { send, must, open: async () => (await send('/state')).status === 200 }
}
const enter = body => browser('').send('/session', 'POST', body)
const file = () => fs.readFileSync(path.join(home, 'data', 'team.json'), 'utf8')
const PASSWORD = 'phrase de passe de test'
const mcpStatus = async authorization => (await rawFetch(`${origin}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) })).status

// ───────────── Rien en solo ─────────────

const solo = browser(await openSession())
check((await solo.must('/me/two-factor')).active === false && (await solo.send('/me/two-factor/setup', 'POST', { password: PASSWORD })).status === 404, 'double authentification proposée sans compte')
const activated = await solo.send('/team', 'POST', { name: 'Camille Chef', email: 'chef@example.com', password: PASSWORD })
const owner = browser(activated.cookie)
const people = {}
for (const [key, role] of [['lina', 'viewer'], ['theo', 'contributor'], ['ali', 'admin']]) {
  const { member, code } = await owner.must('/team/members', 'POST', { name: key, email: `${key}@example.com`, role, businesses: null })
  const joined = await enter({ invite: code, password: PASSWORD })
  check(joined.data.signedIn && !joined.data.step, 'double authentification demandée sans avoir été activée', joined.data)
  people[key] = { ...browser(joined.cookie), id: member.id, email: member.email }
}
const { lina, theo, ali } = people
ok('solo et équipe : rien de plus tant que personne ne l’active')

// ───────────── Activation ─────────────

/** Règle le « téléphone » d'une personne connectée. */
async function protect(person, proof = { password: PASSWORD }, offset = -1) {
  const setup = await person.must('/me/two-factor/setup', 'POST', proof)
  const done = await person.must('/me/two-factor', 'POST', { ticket: setup.ticket, code: codeOf(setup.secret, offset) })
  return { secret: setup.secret, recovery: done.recovery, setup, done }
}
await freshPeriod()
check((await lina.send('/me/two-factor/setup', 'POST', { password: 'mauvais mot de passe' })).status === 400 && await lina.open(), 'activation sans le mot de passe, ou session fermée par un refus')
const draft = await lina.must('/me/two-factor/setup', 'POST', { password: PASSWORD })
check(/^[A-Z2-7]{32}$/.test(draft.secret) && draft.qr.size > 20 && draft.qr.path.length > 1000, 'clé ou QR code absent', draft.qr?.size)
check((await lina.must('/me/two-factor')).active === false, 'activée avant le premier code')
check((await lina.send('/me/two-factor', 'POST', { ticket: draft.ticket, code: '000000' })).status === 400, 'activée avec un code faux')
check((await theo.send('/me/two-factor', 'POST', { ticket: draft.ticket, code: codeOf(draft.secret) })).status === 400, 'réglage d’une autre personne accepté')
const otherBrowser = browser((await enter({ email: lina.email, password: PASSWORD })).cookie)
check(await otherBrowser.open(), 'second navigateur refusé')
const phone = await protect(lina)
check(phone.recovery.length === 10 && new Set(phone.recovery).size === 10 && phone.recovery.every(code => /^[2-9a-kmnp-z]{5}-[2-9a-kmnp-z]{5}$/.test(code)), 'codes de secours mal formés', phone.recovery.length)
check(phone.done.active && phone.done.left === 10 && !(await otherBrowser.open()) && await lina.open(), 'activation : les autres navigateurs restent ouverts')
check(!file().includes(phone.secret) && !phone.recovery.some(code => file().includes(code) || file().includes(code.replace('-', ''))), 'clé ou codes de secours lisibles dans team.json')
const listed = await owner.must('/team')
check(listed.members.find(member => member.id === lina.id).twoFactor === true && !/secret|recovery"|second|period/.test(JSON.stringify(listed.members)), 'la liste des membres montre un secret, ou pas l’état', listed.members)
ok('activation : mot de passe et premier code exigés, rien de lisible sur le disque')

// ───────────── Connexion en deux étapes ─────────────

const firstStep = await enter({ email: lina.email, password: PASSWORD })
check(firstStep.status === 200 && firstStep.data.signedIn === false && firstStep.data.step === 'code' && !firstStep.cookie && !firstStep.data.secret, 'le mot de passe seul ouvre une session, ou montre la clé', firstStep.data)
check((await browser(`operia_${(await browser('').send('/session')).data.workspace}=${firstStep.data.ticket}`).send('/state')).status === 401, 'le ticket donne un accès')
check((await enter({ ticket: 'nimporte', code: codeOf(phone.secret) })).status === 401 && (await enter({ code: codeOf(phone.secret) })).status === 401, 'code accepté sans mot de passe')
check((await enter({ ticket: firstStep.data.ticket, code: codeOf(phone.secret, -1) })).status === 401, 'un code déjà utilisé sert encore')
check((await enter({ ticket: firstStep.data.ticket, code: '' })).status === 401 && (await enter({ ticket: firstStep.data.ticket })).status === 401, 'code vide accepté')
const spaced = codeOf(phone.secret).replace(/^(...)/, '$1 ')
const entered = await enter({ ticket: firstStep.data.ticket, code: spaced })
check(entered.data?.signedIn && entered.cookie && await browser(entered.cookie).open(), 'bon code refusé', entered.data)
check((await enter({ ticket: firstStep.data.ticket, code: codeOf(phone.secret, 1) })).status === 401, 'un ticket sert deux fois')
const again = (await enter({ email: lina.email, password: PASSWORD })).data.ticket
check((await enter({ ticket: again, code: spaced })).status === 401, 'le même code ouvre deux sessions')
const arabic = codeOf(phone.secret, 1).replace(/\d/g, digit => String.fromCharCode(0x660 + Number(digit)))
check((await enter({ ticket: again, code: arabic })).data?.signedIn, 'chiffres arabes refusés')
ok('connexion : mot de passe puis code, chaque code une seule fois')

// ───────────── Codes de secours et essais ─────────────

const ticketFor = async person => (await enter({ email: person.email, password: PASSWORD })).data.ticket
const rescued = await enter({ ticket: await ticketFor(lina), code: ` ${phone.recovery[0].toUpperCase().replace('-', ' ')} ` })
check(rescued.data?.signedIn && rescued.data.left === 9, 'code de secours refusé', rescued.data)
check((await enter({ ticket: await ticketFor(lina), code: phone.recovery[0] })).status === 401, 'un code de secours sert deux fois')
const renewed = await lina.must('/me/two-factor/recovery', 'POST', { password: PASSWORD, code: phone.recovery[1] })
check(renewed.recovery.length === 10 && renewed.left === 10 && (await enter({ ticket: await ticketFor(lina), code: phone.recovery[2] })).status === 401, 'les anciens codes de secours servent encore')
const attempts = []
for (let i = 0; i < 6; i++) attempts.push((await enter({ ticket: await ticketFor(lina), code: '000000' })).status)
check(attempts.includes(429) && attempts.filter(status => status === 401).length <= 5, 'essais de code illimités', attempts)
check((await enter({ ticket: await ticketFor(lina), code: renewed.recovery[0] })).status === 429 && await lina.open(), 'attente contournée par un nouveau mot de passe, ou session fermée')
ok('codes de secours : une fois chacun ; essais limités', attempts)

// ───────────── Lien de mot de passe, désactivation ─────────────

await freshPeriod()
const second = await protect(theo)
const reset = await owner.must(`/team/members/${theo.id}/invite`, 'POST')
const chosen = await enter({ invite: reset.code, password: `${PASSWORD} 2` })
check(chosen.data.signedIn === false && chosen.data.step === 'code' && !chosen.cookie, 'un lien de mot de passe évite le code', chosen.data)
const pendingTicket = (await enter({ email: theo.email, password: `${PASSWORD} 2` })).data.ticket
const back = await enter({ ticket: chosen.data.ticket, code: codeOf(second.secret) })
check(back.data?.signedIn, 'code refusé après un nouveau mot de passe', back.data)
const theoNow = browser(back.cookie)
check((await theoNow.send('/me/two-factor/disable', 'POST', { password: `${PASSWORD} 2` })).status === 400 && (await theoNow.send('/me/two-factor/disable', 'POST', { password: 'mauvais mot de passe', code: second.recovery[0] })).status === 400 && (await theoNow.must('/me/two-factor')).active, 'désactivée sans mot de passe ou sans code')
await theoNow.must('/me/password', 'POST', { current: `${PASSWORD} 2`, password: PASSWORD })
check((await enter({ ticket: pendingTicket, code: second.recovery[1] })).status === 401, 'un ticket survit au changement de mot de passe')
const theoLast = browser((await enter({ ticket: await ticketFor(theo), code: second.recovery[2] })).cookie)
check((await theoLast.must('/me/two-factor/disable', 'POST', { password: PASSWORD, code: second.recovery[3] })).active === false && (await enter({ email: theo.email, password: PASSWORD })).data.signedIn, 'désactivation sans effet')
ok('lien de mot de passe : le code reste demandé ; désactivation protégée')

// ───────────── Exigée de toute l'équipe ─────────────

const theoToken = `Bearer ${(await theoLast.must('/access')).mcpToken}`
check((await owner.send('/team/two-factor', 'PUT', { required: true })).status === 400 && (await owner.must('/team')).required === false, 'exigée par une personne qui ne l’a pas')
await freshPeriod()
const ownerPhone = await protect(owner)
check((await owner.must('/team/two-factor', 'PUT', { required: true })).required && await owner.open() && await lina.open(), 'exiger la double authentification déconnecte qui l’a déjà')
check(!(await theoLast.open()) && !(await ali.open()) && await mcpStatus(theoToken) === 401 && await mcpStatus(mcpHeaders().authorization) === 200, 'un accès sans double authentification reste ouvert')
const forced = await enter({ email: theo.email, password: PASSWORD })
check(forced.data.step === 'setup' && forced.data.secret && !forced.cookie, 'réglage non proposé à la connexion', forced.data)
check((await enter({ ticket: forced.data.ticket, code: '000000' })).status === 401, 'réglage terminé avec un code faux')
const enrolled = await enter({ ticket: forced.data.ticket, code: codeOf(forced.data.secret, -1) })
check(enrolled.data?.signedIn && enrolled.data.recovery.length === 10 && await browser(enrolled.cookie).open() && await mcpStatus(theoToken) === 200, 'réglage à la connexion refusé', enrolled.data)
check((await browser(enrolled.cookie).send('/me/two-factor/disable', 'POST', { password: PASSWORD, code: enrolled.data.recovery[0] })).status === 400, 'désactivée alors que l’équipe l’exige')
const moved = await protect(browser(enrolled.cookie), { password: PASSWORD, code: enrolled.data.recovery[0] }, 0)
check((await enter({ ticket: await ticketFor(theo), code: codeOf(forced.data.secret, 1) })).status === 401 && (await enter({ ticket: await ticketFor(theo), code: codeOf(moved.secret, 1) })).data?.signedIn, 'changement de téléphone : l’ancien sert encore, ou le nouveau est refusé')
const newcomer = await owner.must('/team/members', 'POST', { name: 'Nouvelle', email: 'nouvelle@example.com', role: 'viewer', businesses: null })
check((await enter({ invite: newcomer.code, password: PASSWORD })).data.step === 'setup', 'une personne invitée entre sans la régler')
ok('exigée de tous : accès fermés aussitôt, réglage à la connexion, changement de téléphone')

// ───────────── Téléphone perdu ─────────────

await freshPeriod()
const aliSetup = (await enter({ email: ali.email, password: PASSWORD })).data
const aliNow = browser((await enter({ ticket: aliSetup.ticket, code: codeOf(aliSetup.secret) })).cookie)
check((await aliNow.send(`/team/members/${activated.data.me.id}/two-factor`, 'DELETE')).status === 400 && (await aliNow.send(`/team/members/${ali.id}/two-factor`, 'DELETE')).status === 400, 'un administrateur retire la protection du propriétaire, ou la sienne')
await aliNow.must(`/team/members/${lina.id}/two-factor`, 'DELETE')
check(!(await lina.open()) && (await enter({ email: lina.email, password: PASSWORD })).data.step === 'setup', 'réinitialisation : accès encore ouvert, ou réglage non redemandé')
const local = browser(await openSession())
const rescue = await local.must('/me/two-factor')
check(rescue.trusted && rescue.active && !(await owner.must('/me/two-factor')).trusted, 'le lien de cet ordinateur ne permet pas de se dépanner', rescue)
const replaced = await protect(local, {}, 0)
check(!(await owner.open()) && replaced.secret !== ownerPhone.secret, 'dépannage : l’ancien navigateur reste ouvert')
const changed = await local.send('/me/password', 'POST', { password: `${PASSWORD} neuve` })
check(changed.status === 200 && (await enter({ email: 'chef@example.com', password: `${PASSWORD} neuve` })).data.step === 'code', 'mot de passe oublié : le propriétaire ne peut pas en choisir un autre', changed.data)
const events = (await browser(changed.cookie).must('/team')).events.map(event => event.type)
for (const type of ['two_factor_on', 'two_factor_off', 'two_factor_changed', 'two_factor_reset', 'two_factor_required', 'recovery_used', 'recovery_renewed']) check(events.includes(`team.${type}`), `journal de l’équipe sans « ${type} »`, events)
ok('téléphone perdu : un administrateur réinitialise, le propriétaire se dépanne sur son ordinateur')

// ───────────── Retour au solo ─────────────

await browser(changed.cookie).must('/team/two-factor', 'PUT', { required: false })
const ended = await browser(changed.cookie).send('/team', 'DELETE')
check(ended.status === 200 && !/"secret"|"recovery"/.test(file()) && (await browser(ended.cookie).must('/me/two-factor')).active === false, 'clés gardées après le retour au solo')
ok('retour au solo : clés et codes effacés')
