// Suivi d'un business comme client : budget mensuel (alerte, arrêt, pause et reprise d'une
// mission) et rapport d'activité (chiffres, textes, sections, échappement, PDF).
// Usage : serveur démarré et `node tests/fake-llm.mjs` lancé, puis `node tests/clients.mjs`.
import zlib from 'node:zlib'
import './session.mjs'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
const FAKE = `http://127.0.0.1:${process.env.FAKE_LLM_PORT ?? 4799}`
let business = ''

async function call(method, path, body) {
  return fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(business ? { 'x-business': business } : {}) }, body: body ? JSON.stringify(body) : undefined })
}
async function api(method, path, body) {
  const res = await call(method, path, body)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message}`)
  return json
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 700)}` : ''}`)
}
async function refused(label, promise) {
  const message = await promise.then(() => '', e => e.message)
  check(/→ 4\d\d/.test(message), `${label} : refus attendu`, message)
}
async function until(label, probe) {
  for (let i = 0; i < 80; i++) {
    const found = await probe()
    if (found) return found
    await sleep(250)
  }
  throw new Error(`trop long : ${label}`)
}
async function newBusiness(name, activity) {
  business = ''
  business = (await api('POST', '/businesses', { name, activity, language: 'fr' })).id
  await api('POST', '/discovery/extract')
  const config = await api('GET', '/onboarding/config')
  await api('POST', '/onboarding/configure', { agents: config.agents.map(a => a.slug) })
  await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose'))
  return business
}

await api('PUT', '/settings/locale', { locale: 'fr' })

// ───────────── Rapports (en simulation) ─────────────
const demo = await api('POST', '/simulation/demo', { language: 'fr' })
business = demo.id
// « Préparé par » : le dernier nom donné (la suite reviews en laisse un), sinon celui de l'agence.
const lastName = (await api('GET', '/reviews')).sender
await api('PUT', '/report-brand', { name: 'Agence Horizon' })
const report = await api('POST', '/reports', { period: 'quarter' })
check(report.author === (lastName || 'Agence Horizon'), '« Préparé par » ne reprend ni le dernier nom, ni celui de l’agence', report.author)
await api('PUT', '/report-brand', {})
const shown = Object.fromEntries(report.sections.map(s => [s.id, s]))
check(report.simulated, 'un rapport sur des données simulées doit le dire', report)
check(shown.figures.count > 0 && shown.work.count > 0 && shown.emails.count > 0, 'rapport vide malgré l’activité', report.sections)
check(!shown.cost.shown && !shown.decisions.shown, 'coût et décisions internes ne doivent pas être montrés d’office au client', report.sections)
check(report.intro.length > 20 && report.partial, 'résumé absent ou période mal décrite', report)
const page = async id => (await call('GET', `/reports/${id}/view`)).text()
let html = await page(report.id)
check(html.includes('données simulées') && html.includes(report.title), 'le document n’annonce pas les données simulées')
check(!html.includes('<script'), 'le document contient un script')
check(!/Valider et publier|attend votre/i.test(html), 'le document du client contient une consigne interne')
ok('rapport créé', { titre: report.title, sections: report.sections.filter(s => s.shown && s.count).map(s => s.id) })

// Textes libres : échappés, mis en forme, conservés quand les chiffres sont actualisés.
await api('PATCH', `/reports/${report.id}`, { title: 'Bilan <b>client</b>', intro: 'Bonjour <script>alert(1)</script>\n\n- **Point** & suite', author: 'Agence "Test"', sections: ['figures', 'cost', 'inconnue'] })
html = await page(report.id)
check(!html.includes('<script') && !html.includes('<b>client') && html.includes('&lt;script&gt;'), 'texte libre non échappé')
check(html.includes('<strong>Point</strong> &amp; suite') && html.includes('Agence &quot;Test&quot;'), 'mise en forme ou auteur absents')
const refreshed = await api('POST', `/reports/${report.id}/refresh`)
check(refreshed.intro.startsWith('Bonjour <script>'), 'texte de l’utilisateur remplacé par l’actualisation', refreshed.intro)
check(refreshed.sections.filter(s => s.shown).map(s => s.id).join() === 'figures,cost', 'sections mal enregistrées', refreshed.sections)
const second = await api('POST', '/reports', { period: 'last_month' })
check(second.author === 'Agence "Test"' && !second.partial, 'auteur non repris ou mois passé noté en cours', second)
await refused('titre vide', api('PATCH', `/reports/${second.id}`, { title: '  ' }))
await refused('dates inversées', api('POST', '/reports', { period: 'custom', from: '2026-05-10', to: '2026-05-01' }))
await refused('période à venir', api('POST', '/reports', { period: 'custom', from: '2999-01-01', to: '2999-02-01' }))
ok('textes échappés et conservés')

// Marque de l'agence : sur tous les rapports, sans toucher aux textes ni aux chiffres.
/** Petit PNG uni, fabriqué ici : signature, en-tête, pixels et fin. */
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(zlib.crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: width }, () => Buffer.from([200, 40, 90])))])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}
const image = (type, content) => `data:image/${type};base64,${Buffer.from(content).toString('base64')}`
check((await page(second.id)).includes('Généré avec Operia') && !(await page(second.id)).includes('<img'), 'sans marque, le document a changé')
const logo = image('png', png(120, 40))
const brand = await api('PUT', '/report-brand', { name: ' Agence "Horizon" <b> ', color: '#FFD400', contact: 'horizon.test · 01 23 45 67 89', logo })
check(brand.name === 'Agence "Horizon" <b>' && brand.color === '#ffd400' && brand.logo === logo && (await api('GET', '/report-brand')).logo === logo, 'marque mal enregistrée', { ...brand, logo: brand.logo.length })
html = await page(second.id)
check(html.includes(`<img class="logo" src="${logo}" alt="Agence &quot;Horizon&quot; &lt;b&gt;">`) && html.includes('horizon.test · 01 23 45 67 89'), 'logo ou coordonnées absents du document')
check(!html.includes('Operia') && !html.includes('<b>'), 'le document cite encore Operia, ou la marque n’est pas échappée')
const [, accent, ink] = html.match(/--accent:(#\w{6});--ink:(#\w{6})/)
const contrast = (color) => {
  const [r, g, b] = [1, 3, 5].map(at => Number.parseInt(color.slice(at, at + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}
check(accent === '#ffd400' && contrast(ink) >= 4.5 && contrast(ink) < 6, 'couleur claire illisible dans les textes', [accent, ink, contrast(ink)])
const policy = (await call('GET', `/reports/${second.id}/view`)).headers.get('content-security-policy')
check(policy.includes('img-src data:') && policy.includes('default-src \'none\''), 'le document peut charger autre chose que son logo', policy)
check((await api('GET', `/reports/${second.id}`)).author === 'Agence "Test"', 'la marque a changé un texte du rapport')
// Aperçu : ce qui est en cours de saisie, sans rien enregistrer.
const sample = (await api('POST', '/report-brand/preview', { name: 'Essai', color: '#0a7d5a' })).html
check(sample.includes('Essai') && sample.includes('--accent:#0a7d5a') && !sample.includes('<img') && (await api('GET', '/report-brand')).name === brand.name, 'aperçu faux, ou enregistré')
// Seules de vraies images passent, quel que soit le type annoncé.
const svg = '<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>'
check((await api('PUT', '/report-brand', { logo: image('png', svg) })).logo === image('svg+xml', svg), 'SVG refusé, ou type non corrigé')
for (const [label, body] of Object.entries({
  'page web': { logo: image('png', '<html><svg></svg></html>') },
  'adresse extérieure': { logo: 'https://example.com/logo.png' },
  'attribut ajouté': { logo: `${logo}" onerror="alert(1)` },
  'logo trop lourd': { logo: image('png', Buffer.concat([png(4, 4), Buffer.alloc(400_001)])) },
  'couleur inconnue': { color: 'red;}body{display:none' },
})) await refused(`marque, ${label}`, api('PUT', '/report-brand', body))
check((await api('GET', '/report-brand')).logo.startsWith('data:image/svg+xml'), 'un refus a modifié la marque')
await api('PUT', '/report-brand', { name: 'Agence Horizon', color: '#c8285a', contact: 'horizon.test', logo })
ok('marque de l’agence', { teinte: `${accent} → ${ink}` })

const { pdf } = await api('GET', '/reports')
if (!pdf) {
  await refused('PDF sans navigateur', api('GET', `/reports/${report.id}/pdf`))
  console.log('  (aucun navigateur Edge ou Chrome sur cette machine : export PDF non vérifié)')
}
else {
  const response = await call('GET', `/reports/${report.id}/pdf`)
  const file = Buffer.from(await response.arrayBuffer())
  check(response.ok && response.headers.get('content-type') === 'application/pdf' && file.subarray(0, 5).toString() === '%PDF-', 'PDF invalide', response.status)
  check(/\/Subtype\s*\/Image/.test(file.toString('latin1')), 'logo absent du PDF')
  check(!/[<>"]/.test(decodeURIComponent(response.headers.get('content-disposition').split("''")[1])), 'nom de fichier invalide', response.headers.get('content-disposition'))
  ok('PDF exporté', `${Math.round(file.length / 1024)} Ko`)
}
// Retirer les données simulées retire aussi les rapports qui en contiennent. Celui du mois passé
// n'en contient pas toujours : la démonstration couvre 28 jours, donc rien en fin de mois.
await api('DELETE', '/simulation')
const remaining = (await api('GET', '/reports')).items
check(!remaining.some(item => item.simulated || item.id === report.id) && remaining.length === (second.simulated ? 0 : 1), 'rapports simulés restants', remaining.map(item => [item.title, item.simulated]))
ok('rapports simulés supprimés avec la simulation')

// ───────────── Budget ─────────────
// Les deux clients sont configurés en simulation : le faux modèle ne sait pas mener la découverte.
const other = await newBusiness('Client Sans Plafond', 'Je vends du thé en ligne.')
const client = await newBusiness('Client Budget', 'Je conseille des restaurants sur leur carte et leurs prix.')
let budget = await api('GET', '/budget')
check(budget.limit === null && budget.state === 'none' && !budget.blocked, 'un business ne devrait pas avoir de plafond d’office', budget)
await refused('plafond négatif', api('PUT', '/budget', { limit: -3 }))
await refused('plafond en lettres', api('PUT', '/budget', { limit: 'dix' }))
await refused('alerte à 100 %', api('PUT', '/budget', { alert: 100 }))
budget = await api('PUT', '/budget', { limit: '1,5', alert: 40, stop: true })
check(budget.limit === 1.5 && budget.alert === 40 && budget.state === 'ok', 'plafond mal enregistré', budget)

// Un modèle au prix volontairement élevé : chaque appel compte.
const models = (price) => [{ id: 'fake-large', label: 'fake-large', tier: 'reasoning', in: price, out: price * 3 }, { id: 'fake-mini', label: 'fake-mini', tier: 'balanced', in: price, out: price * 3 }]
await api('PATCH', '/providers/custom', { apiKey: 'sk-openai-fake', baseUrl: FAKE, enabled: true, models: models(300) })
await api('PUT', '/routing', { reasoning: 'custom:fake-large', balanced: 'custom:fake-mini', fast: 'custom:fake-mini' })
await api('PUT', '/routing/policy', { strategy: 'balanced', fallback: true, escalation: false })
async function ask(text, conversationId) {
  const sent = await api('POST', '/chat', { text, conversationId })
  return until('réponse de l’orchestrateur', async () => {
    const last = (await api('GET', `/conversations/${sent.conversationId}`)).messages.at(-1)
    return last.role === 'orchestrator' && !last.pending ? last : null
  })
}
const events = async type => (await api('GET', '/activity')).events.filter(e => e.type === type)
const spentRuns = async () => (await api('GET', '/journal?days=2')).runs.length

const first = await ask('Où en est-on ?')
check(first.kind !== 'error', 'première réponse en erreur', first)
budget = await until('alerte', async () => { const b = await api('GET', '/budget'); return b.state === 'alert' ? b : null })
check(budget.spent > 0.6 && budget.spent < 1.5 && !budget.blocked, 'dépense mal comptée', budget)
check((await events('budget.alert')).length === 1, 'l’alerte devrait être signalée une seule fois', await events('budget.alert'))
ok('alerte à 40 %', { dépensé: Math.round(budget.spent * 100) / 100, plafond: budget.limit })

// Le plafond est dépassé pendant un travail : le suivant est refusé, sans appel au modèle.
for (let i = 0; i < 4 && (await api('GET', '/budget')).state !== 'reached'; i++) await ask(`Encore une question (${i}) ?`)
budget = await api('GET', '/budget')
check(budget.blocked, 'le plafond devrait bloquer', budget)
const before = await spentRuns()
const stopped = await ask('Et maintenant ?')
check(/budget/i.test(stopped.content) && await spentRuns() === before, 'un agent a travaillé malgré le plafond', stopped.content)
check((await events('budget.reached')).length === 1, 'plafond atteint : un seul signalement attendu')
check((await api('GET', '/guide')).next[0]?.id === 'budget', 'le guide devrait d’abord parler du budget', (await api('GET', '/guide')).next)
check((await api('GET', '/dashboard')).budget.blocked, 'tableau de bord sans le budget')
ok('arrêt au plafond', stopped.content.slice(0, 110))

// Une mission approuvée se met en pause, puis reprend là où elle en était.
const routine = await api('POST', '/routines', { name: 'Trois études', every: 'manual', steps: [1, 2, 3].map(n => ({ type: 'agent', kind: 'research', title: `Étude ${n}`, task: `Étudie le sujet ${n}.` })) })
await api('PUT', '/budget', { limit: budget.spent + 1 })
await api('POST', `/routines/${routine.id}/run`)
const run = await until('pause pour budget', async () => { const r = (await api('GET', `/routines/${routine.id}`)).runs[0]; return ['waiting', 'done', 'failed'].includes(r.status) ? r : null })
check(run.status === 'waiting', 'la routine devrait attendre le budget', run)
budget = await api('GET', '/budget')
check(budget.paused.length === 1, 'mission en pause non signalée', budget.paused)
let mission = await api('GET', `/missions/${budget.paused[0].id}`)
const kept = mission.tasks.filter(t => t.status === 'done').length
check(kept >= 1 && mission.tasks.some(t => t.status === 'todo') && !mission.tasks.some(t => t.status === 'failed'), 'le travail fait devrait être gardé et le reste attendre', mission.tasks.map(t => t.status))
await refused('reprise au plafond', api('POST', `/missions/${mission.id}/approve`))
check((await api('GET', `/missions/${mission.id}`)).status === 'waiting', 'une mission ne doit pas reprendre tant que le budget est atteint')
await api('PUT', '/budget', { limit: budget.spent + 20 })
await api('POST', `/missions/${mission.id}/approve`)
await until('fin de la routine reprise', async () => (await api('GET', `/routines/${routine.id}`)).runs[0].status === 'done')
mission = await api('GET', `/missions/${mission.id}`)
check(mission.status === 'done' && mission.tasks.every(t => t.status === 'done'), 'mission non terminée après reprise', mission.tasks.map(t => t.status))
ok('mission en pause puis reprise', { étapes_avant_la_pause: kept, statut: mission.status })

// « Seulement prévenir » : le plafond n'arrête personne. Chaque business a le sien.
budget = await api('PUT', '/budget', { limit: 0.5, stop: false })
check(budget.state === 'reached' && !budget.blocked, 'le mode « prévenir » ne doit pas bloquer', budget)
check((await ask('On continue ?')).kind !== 'error', 'réponse attendue malgré le plafond')
await api('PUT', '/budget', { stop: true })
business = other
check((await ask('Bonjour, par quoi commencer ?')).kind !== 'error', 'le plafond d’un client a bloqué un autre client')
business = client
const overview = await api('GET', '/budgets')
const rows = [client, other].map(id => overview.items.find(item => item.id === id))
check(rows[0].state === 'reached' && rows[1].limit === null && rows[1].spent > 0, 'vue d’ensemble fausse', rows)
ok('plafond propre à chaque client', rows.map(r => [r.name, r.state]))

// Un modèle sans tarif : sa dépense n'est pas comptée, il faut le dire.
await api('PATCH', '/providers/custom', { models: models(300).map(({ in: _in, out: _out, ...model }) => model) })
check((await api('GET', '/budget')).unpriced.length >= 1, 'modèles sans tarif non signalés')
ok('modèles sans tarif signalés')

// ── Solde chez les fournisseurs ──
await api('PATCH', '/providers/custom', { models: models(300) })
const balance = async (id, fresh = '') => (await api('GET', `/providers/balances${fresh}`)).items.find(item => item.id === id)
let credit = await balance('custom')
check(credit.source === 'none' && credit.amounts.length === 0 && credit.spent7 > 0, 'un fournisseur sans solde lisible doit le dire', credit)
await refused('solde négatif', api('PUT', '/providers/custom/balance', { amount: '-1' }))
await refused('solde en lettres', api('PUT', '/providers/custom/balance', { amount: 'dix' }))
await api('PUT', '/providers/custom/balance', { amount: '50,5' })
credit = await balance('custom')
check(credit.source === 'manual' && credit.amounts[0].amount === 50.5 && credit.state === 'ok', 'solde saisi mal enregistré', credit)
const spentBefore = (await api('GET', '/budget')).spent
await api('PUT', '/budget', { limit: null })
await ask('Une question de plus ?')
credit = await balance('custom')
const spentSince = (await api('GET', '/budget')).spent - spentBefore
check(spentSince > 0 && Math.abs(50.5 - spentSince - credit.amounts[0].amount) < 1e-6, 'le solde saisi doit baisser avec les dépenses', [credit, spentSince])
await api('PUT', '/providers/custom/balance', { amount: '' })
check((await balance('custom')).source === 'none', 'solde non oublié')
await api('PATCH', '/providers/custom', { apiKey: '', baseUrl: '', enabled: false, models: [] })
ok('solde saisi puis décompté', { avant: 50.5, après: Math.round(credit.amounts[0].amount * 100) / 100 })

const initial = (await api('GET', '/providers')).providers
const reset = id => api('PATCH', `/providers/${id}`, { apiKey: '', baseUrl: initial.find(p => p.id === id).baseUrl, enabled: false })
await api('PATCH', '/providers/deepseek', { apiKey: 'sk-good', baseUrl: `${FAKE}/ds`, enabled: true })
credit = await balance('deepseek')
check(credit.source === 'api' && credit.amounts.length === 1 && credit.amounts[0].amount === 1.3 && credit.amounts[0].currency === 'USD' && credit.state === 'ok', 'solde DeepSeek mal lu', credit)
const reads = async () => (await (await fetch(`${FAKE}/__log`)).json()).filter(entry => entry.api === 'balance').length
const count = await reads()
await balance('deepseek')
check(await reads() === count, 'le solde ne doit pas être relu à chaque affichage')
await balance('deepseek', '?fresh=1')
check(await reads() === count + 1, '« Actualiser » doit relire le solde')
await api('PATCH', '/providers/deepseek', { apiKey: 'sk-empty' })
check((await balance('deepseek')).state === 'empty', 'crédit épuisé non signalé', await balance('deepseek'))
await api('PUT', '/routing', { reasoning: 'deepseek:deepseek-v4-pro', balanced: '', fast: '' })
const broke = await ask('Tu m’entends ?')
check(/crédit épuisé chez DeepSeek/i.test(broke.content) && broke.content.includes('DeepSeek'), 'le refus faute de crédit doit être clair', broke.content)
await api('PATCH', '/providers/deepseek', { apiKey: 'sk-bad' })
credit = await balance('deepseek')
check(credit.source === 'none' && /clé/i.test(credit.error) && !JSON.stringify(credit).includes('sk-bad'), 'clé refusée mal signalée', credit)
await reset('deepseek')
check(!(await balance('deepseek')), 'un fournisseur éteint ne doit pas apparaître')
ok('solde DeepSeek : lu, gardé cinq minutes, épuisé, clé refusée', broke.content.slice(0, 90))

for (const [key, expected] of [['sk-management', [12.5, false]], ['sk-capped', [4.25, true]], ['sk-plain', null]]) {
  await api('PATCH', '/providers/openrouter', { apiKey: key, baseUrl: `${FAKE}/or`, enabled: true })
  credit = await balance('openrouter')
  check(expected ? credit.source === 'api' && credit.amounts[0].amount === expected[0] && credit.keyLimit === expected[1] : credit.source === 'none' && !credit.error, `solde OpenRouter (${key})`, credit)
}
await reset('openrouter')
ok('solde OpenRouter : compte, plafond de la clé, ou rien')
await api('PUT', '/routing', { reasoning: '', balanced: '', fast: '' })
console.log('\nBudget et rapports : tout est conforme.')
