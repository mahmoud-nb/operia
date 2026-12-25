// Changement de base depuis l'interface : test de connexion, copie des données,
// bascule sans redémarrage, puis retour à la base d'origine.
//   BASE=http://127.0.0.1:4810/api TARGET_URL=postgresql://… node tests/database.mjs
// Le serveur doit utiliser sa base par défaut (SQLite, sans OPERIA_DATABASE_URL) et contenir
// des données (lancez avant « node tests/e2e.mjs »). La base cible doit être vide.
import './session.mjs'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
const TARGET = process.env.TARGET_URL
if (!TARGET) throw new Error('TARGET_URL manquant : adresse d’une base vide (postgresql://, mysql://, mariadb://).')

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function api(method, path, body, business) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(business ? { 'x-business': business } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

function ok(label, detail) {
  console.log(`✔ ${label}${detail === undefined ? '' : ` → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}

async function waitTransfer() {
  for (let i = 0; i < 600; i++) {
    const status = await api('GET', '/database/transfer')
    if (status.state !== 'running') return status
    await sleep(250)
  }
  throw new Error('transfert trop long')
}

const masked = url => url.replace(/:[^:@/]*@/, ':••••@')

// Un lien déjà envoyé à un client : il doit s'ouvrir après la copie, avec la réponse reçue.
const mcp = async (name, args) => (await fetch(`${new URL(BASE).origin}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).text()
const owner = (await api('GET', '/state')).businesses.at(-1)
if (!owner) throw new Error('aucun business : lancez avant « node tests/e2e.mjs »')
const content = (await mcp('submit_for_approval', { business: owner.code, type: 'publication', title: 'Avant la copie', content: 'Texte accepté' })).match(/reference (\w+)/)[1]
const link = await api('POST', '/reviews', { recipient: 'Nadia', approvals: [content] }, owner.id)
const review = async (body = {}) => {
  const response = await fetch(`${new URL(BASE).origin}/review`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: link.code, ...body }) })
  const page = await response.json()
  if (!response.ok) throw new Error(`lien d’un client : ${response.status} ${page.error}`)
  return page.items[0]
}
const read = await review()
await review({ item: read.id, digest: read.digest, answer: 'approved' })

const before = await api('GET', '/database')
if (before.dialect !== 'sqlite' || before.locked) throw new Error(`le serveur doit utiliser SQLite sans OPERIA_DATABASE_URL (actuel : ${before.dialect}, ${before.source})`)
if (!before.businesses) throw new Error('aucun business : lancez avant « node tests/e2e.mjs »')
ok('base actuelle', { dialect: before.dialect, version: before.version, rows: before.rows, migrations: before.migrations })
const sample = (await api('GET', '/state')).businesses.at(-1)
const tasksBefore = await api('GET', '/tasks', undefined, sample.id)

// Adresses refusées ou injoignables : message compréhensible, rien n'est écrit.
const bad = await api('POST', '/database/test', { url: 'ftp://example.com/x' })
if (bad.ok || bad.error.code !== 'unsupported') throw new Error(`adresse inconnue : ${JSON.stringify(bad)}`)
const refused = await api('POST', '/database/test', { url: TARGET.replace(/@([^:/]+):(\d+)/, '@127.0.0.1:1') })
if (refused.ok || refused.error.code !== 'refused') throw new Error(`port fermé : ${JSON.stringify(refused)}`)
const wrongPassword = await api('POST', '/database/test', { url: TARGET.replace(/:([^:@/]*)@/, ':wrong-password@') })
if (wrongPassword.ok || wrongPassword.error.code !== 'auth') throw new Error(`mauvais mot de passe : ${JSON.stringify(wrongPassword)}`)
if (JSON.stringify([refused, wrongPassword]).includes(new URL(TARGET).password)) throw new Error('mot de passe renvoyé à l’interface')
ok('erreurs de connexion expliquées', [bad.message, refused.message, wrongPassword.message])

// Base cible vide : copie des données puis bascule.
const probe = await api('POST', '/database/test', { url: TARGET })
if (!probe.ok || probe.state !== 'empty' || probe.url.includes(new URL(TARGET).password)) throw new Error(`test de la base cible : ${JSON.stringify(probe)}`)
ok('base cible testée', { version: probe.version, state: probe.state, url: probe.url })
const refusedUse = await api('POST', '/database/switch', { url: TARGET, mode: 'use' }).catch(e => e.message)
if (!/400/.test(refusedUse)) throw new Error('une base vide ne peut pas être « utilisée » sans copie')

const started = await api('POST', '/database/switch', { url: TARGET, mode: 'copy' })
if (started.state !== 'running') throw new Error(`transfert : ${JSON.stringify(started)}`)
// Pendant le transfert, le reste de l'API est suspendu.
const during = await fetch(`${BASE}/state`).then(r => r.status)
const done = await waitTransfer()
if (done.state !== 'done') throw new Error(`transfert échoué : ${done.error}`)
ok('données copiées', { rows: done.progress?.copied, total: done.progress?.total, apiPendantLeTransfert: during })

const after = await api('GET', '/database')
if (after.dialect === 'sqlite' || after.rows !== before.rows || after.businesses !== before.businesses || after.source !== 'workspace' || after.migrations.pending) {
  throw new Error(`après la bascule : ${JSON.stringify(after)}`)
}
const tasksAfter = await api('GET', '/tasks', undefined, sample.id)
if (JSON.stringify(tasksAfter.map(t => [t.id, t.title, t.status])) !== JSON.stringify(tasksBefore.map(t => [t.id, t.title, t.status]))) throw new Error('les tâches diffèrent après la copie')
const kept = await review()
if (kept.state !== 'approved' || kept.content !== 'Texte accepté') throw new Error(`lien d’un client après la copie : ${JSON.stringify(kept)}`)
if ((await api('POST', `/reviews/${link.id}/invite`, {}, owner.id)).code !== link.code) throw new Error('lien d’un client impossible à recopier après la copie')
ok('lien d’un client : ouvert après la copie, réponse gardée')
ok('nouvelle base utilisée', { dialect: after.dialect, version: after.version, rows: after.rows, url: after.url })

// L'application fonctionne sur la nouvelle base : écriture et lecture.
const created = await api('POST', '/tasks', { title: 'Créée après la bascule', description: 'Vérification', priority: 2 }, sample.id)
const listed = await api('GET', '/tasks', undefined, sample.id)
if (!listed.some(t => t.id === created.id)) throw new Error('écriture sur la nouvelle base')
const brief = await api('GET', '/business', undefined, sample.id)
if (brief.id !== sample.id) throw new Error('lecture du business')
ok('écriture et lecture sur la nouvelle base', created.title)

// Retour à SQLite : la base d'origine contient toujours les données d'avant la bascule.
const back = await api('POST', '/database/test', { url: 'file:operia.db' })
if (!back.ok || back.state !== 'operia') throw new Error(`base d'origine : ${JSON.stringify(back)}`)
const copyRefused = await api('POST', '/database/switch', { url: 'file:operia.db', mode: 'copy' }).catch(e => e.message)
if (!/400/.test(copyRefused)) throw new Error('copie vers une base non vide acceptée')
await api('POST', '/database/switch', { url: 'file:operia.db', mode: 'use' })
const restored = await waitTransfer()
const original = await api('GET', '/database')
if (restored.state !== 'done' || original.dialect !== 'sqlite' || original.source !== 'default' || original.rows !== before.rows) throw new Error(`retour à SQLite : ${JSON.stringify({ restored, original })}`)
if ((await api('GET', '/tasks', undefined, sample.id)).some(t => t.id === created.id)) throw new Error('la base d’origine ne doit pas contenir la tâche créée après la bascule')
ok('retour à la base d’origine', { dialect: original.dialect, rows: original.rows })

// La base cible contient maintenant des données Operia : elle peut être reprise telle quelle.
const reuse = await api('POST', '/database/test', { url: TARGET })
if (!reuse.ok || reuse.state !== 'operia' || reuse.businesses !== before.businesses) throw new Error(`reprise : ${JSON.stringify(reuse)}`)
ok('base cible reconnue comme base Operia', { target: masked(TARGET).replace(/^.*@/, ''), businesses: reuse.businesses, rows: reuse.rows })
