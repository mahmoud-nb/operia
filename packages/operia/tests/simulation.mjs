// Simulation d'un business, sans modèle IA : objectifs de l'utilisateur, mission, validations
// en série, temps qui avance, guide « prochaine étape », démonstration et nettoyage.
// Usage : serveur démarré sans clé de fournisseur, puis `node tests/simulation.mjs`.
import './session.mjs'

const BASE = process.env.BASE || 'http://127.0.0.1:4830/api'
let business = ''

async function api(method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(business ? { 'x-business': business } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message}`)
  return json
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ok = (label, value) => console.log(`✔ ${label}${value !== undefined ? ` → ${typeof value === 'string' ? value : JSON.stringify(value)}` : ''}`)
function check(condition, message, value) {
  if (!condition) throw new Error(`${message}${value !== undefined ? ` : ${JSON.stringify(value).slice(0, 600)}` : ''}`)
}
const refused = (method, path, body) => api(method, path, body).then(() => '', e => e.message)
const trend = (trends, id) => trends.series.find(s => s.id === id).values
const sum = values => values.reduce((a, b) => a + b, 0)

// ── Un business décrit en quelques phrases ──
business = (await api('POST', '/businesses', { name: 'Studio Pixel Test', activity: 'Je crée des sites web pour les restaurants et les hôtels à Lille. Je gère aussi leurs photos.', language: 'fr' })).id
let next = await api('GET', '/guide')
check(next.next[0]?.id === 'onboarding' && !next.checklist.length, 'le guide devrait mener au parcours de démarrage', next)
await api('POST', '/discovery/extract')
const questions = await api('GET', '/questions?status=open')
const about = questions.find(q => /résultat|objectif/i.test(q.question))
check(about, 'aucune question sur les objectifs', questions.map(q => q.question))
await api('POST', `/questions/${about.id}/answer`, { answer: 'Signer six restaurants en trois mois.' })
const config = await api('GET', '/onboarding/config')
await api('POST', '/onboarding/configure', { agents: config.agents.filter(a => a.enabled).map(a => a.slug) })
await api('POST', '/onboarding/activate', await api('POST', '/onboarding/propose'))
const { goals } = await api('GET', '/dashboard')
const signed = goals.find(g => /six restaurants/i.test(g.name))
check(Number(signed?.target) === 6, "l'objectif de l'utilisateur n'est pas repris", goals.map(g => [g.name, g.target]))
check(signed.link?.measure === 'customers_won' && signed.current === 0, "l'objectif de l'utilisateur n'est pas mesuré", signed)
ok("objectif de l'utilisateur repris et mesuré", { name: signed.name, target: signed.target, measure: signed.link.measure })
next = await api('GET', '/guide')
check(next.next[0]?.id === 'firstMission' && next.next[0].action?.kind === 'ask', 'le guide devrait proposer la première mission', next.next)
ok('guide : première mission')

// ── Une mission ──
const chat = await api('POST', '/chat', { text: 'Je veux trouver de nouveaux clients.' })
let mission
for (let i = 0; i < 40 && !mission; i++) {
  await sleep(250)
  mission = (await api('GET', `/conversations/${chat.conversationId}`)).missions[0]
}
check(mission, 'aucune mission proposée')
await api('POST', `/missions/${mission.id}/approve`)
for (let i = 0; i < 60 && !['done', 'failed'].includes(mission.status); i++) {
  await sleep(400)
  mission = await api('GET', `/missions/${mission.id}`)
}
check(mission.status === 'done', 'mission non terminée', mission.status)
const prospects = (await api('GET', '/pipeline')).prospects
const emails = mission.approvals.filter(a => a.type === 'email')
const posts = mission.approvals.filter(a => a.type === 'publication')
check(emails.length === 3 && new Set(emails.map(a => a.payload.target)).size === 3, 'trois emails à trois prospects attendus', emails.map(a => a.payload.target))
check(emails.every(a => prospects.some(p => p.name === a.payload.target)), 'un email vise un prospect inconnu', emails.map(a => a.payload.target))
check(posts.length === 1, 'une publication attendue', mission.approvals.map(a => a.type))
check(mission.tasks.some(t => t.output?.includes(posts[0].title)), 'le livrable cite une autre publication que celle à valider', posts[0].title)
ok('mission : emails et publication cohérents', { emails: emails.map(a => a.payload.target), publication: posts[0].title })

// L'avis dépend du contenu : une publication qui finit par une question est prête.
const verdicts = {}
for (const approval of mission.approvals) {
  let advice
  for (let i = 0; i < 40 && advice?.status !== 'ready'; i++) {
    advice = (await api('GET', `/advice/approval/${approval.id}`)).advice
    if (advice?.status !== 'ready') await sleep(250)
  }
  check(advice?.summary && ['approve', 'edit'].includes(advice.verdict), 'avis absent', advice)
  verdicts[approval.title] = advice.verdict
}
check(verdicts[posts[0].title] === (/[?؟]\s*$/.test(posts[0].payload.content.trim()) ? 'approve' : 'edit'), "l'avis ne tient pas compte du contenu", verdicts)
ok('avis selon le contenu', verdicts)

// ── Valider, réaliser, laisser passer le temps ──
next = await api('GET', '/guide')
check(next.next[0]?.id === 'approvals' && next.next[0].params.n === 4, 'le guide devrait mener aux validations', next.next)
for (const approval of mission.approvals) await api('POST', `/approvals/${approval.id}/decide`, { action: 'approve' })
next = await api('GET', '/guide')
check(next.next[0]?.id === 'publishAll' && next.next[0].params.n === 4, 'le guide devrait mener aux éléments à réaliser', next.next)
check(!next.next.some(s => s.id === 'contact' && emails.some(a => a.payload.target === s.params.name)), 'le guide propose de contacter un prospect dont l’email est prêt', next.next)
for (const approval of mission.approvals) await api('POST', `/approvals/${approval.id}/decide`, { action: 'manual_done', note: '' })
let world = await api('GET', '/simulation')
for (let i = 0; i < 20 && world.waiting < 4; i++) {
  await sleep(200)
  world = await api('GET', '/simulation')
}
check(world.enabled && world.day === 0 && world.waiting === 4, 'quatre actions devraient attendre une réponse', world)
check((await refused('POST', '/simulation/advance', { days: 3 })).includes('400'), 'durée inconnue acceptée')
world = await api('POST', '/simulation/advance', { days: 7 })
check(world.day === 7 && world.waiting === 0 && world.report.events.length >= 4, 'le marché devrait réagir aux quatre actions', world)
ok('une semaine plus tard', world.report.events.map(e => `${e.kind}: ${e.title}`))
const dashboard = await api('GET', '/dashboard')
check(sum(trend(dashboard.trends, 'emails_sent')) === 3 && sum(trend(dashboard.trends, 'posts_published')) === 1, 'tendances fausses', dashboard.trends.series)
check(trend(dashboard.trends, 'emails_sent').at(-1) === 0, 'les emails devraient dater de la semaine passée', trend(dashboard.trends, 'emails_sent'))
const { funnel } = dashboard.trends
check(funnel.contacted >= 3 && funnel.total >= funnel.contacted && funnel.contacted >= funnel.discussion && funnel.discussion >= funnel.customer, 'entonnoir incohérent', funnel)
next = await api('GET', '/guide')
const done = Object.fromEntries(next.checklist.map(item => [item.id, item.done]))
check(done.mission && done.approve && done.measure, 'premiers pas non cochés', next.checklist)
ok('tendances, entonnoir et premiers pas', { funnel, done })

// Un client signé fait avancer l'objectif de l'utilisateur.
const buyer = (await api('GET', '/pipeline')).prospects.find(p => p.name === emails[0].payload.target)
await api('POST', `/pipeline/${buyer.id}/stage`, { stage: 'customer' })
const reached = (await api('GET', '/dashboard')).goals.find(g => g.name === signed.name)
check(reached.current === 1, "un client signé devrait compter dans l'objectif", reached)
ok("objectif de l'utilisateur mis à jour", { current: reached.current, target: reached.target, status: reached.status })

// ── Retirer ce qui est inventé ──
const cleared = await api('DELETE', '/simulation')
world = await api('GET', '/simulation')
check(cleared.removed > 0 && world.simulated === 0 && world.day === 0, 'données simulées restantes', world)
check(!(await api('GET', '/pipeline')).prospects.some(p => p.data?.simulated), 'prospects simulés restants')
ok('données simulées supprimées', cleared.removed)

// ── Démonstration, dans les trois langues ──
business = ''
for (const language of ['fr', 'en', 'ar']) {
  business = ''
  const demo = await api('POST', '/simulation/demo', { language })
  business = demo.id
  const [state, board, view, pending, pipeline] = await Promise.all([api('GET', '/simulation'), api('GET', '/dashboard'), api('GET', '/guide'), api('GET', '/approvals?status=pending'), api('GET', '/pipeline')])
  const customers = pipeline.prospects.filter(p => p.stage === 'customer').length
  check(state.demo && state.day >= 21, `démonstration ${language} : le temps n'a pas avancé`, state)
  check(customers >= 1, `démonstration ${language} : aucun client signé`)
  check(sum(trend(board.trends, 'emails_sent')) >= 3 && sum(trend(board.trends, 'posts_published')) >= 1, `démonstration ${language} : activité trop faible`, board.trends.series)
  check(pending.items.length >= 1 && view.next.length >= 1, `démonstration ${language} : rien à décider`, view.next)
  if (language === 'ar') check(/[؀-ۿ]/.test(pending.items[0].title), 'démonstration arabe : contenu dans une autre langue', pending.items[0].title)
  // Le menu, le bouton « À faire » et les pages annoncent les mêmes nombres.
  const [inbox, todo, open, tasks, insights, missions, journal] = await Promise.all([api('GET', '/inbox'), api('GET', '/approvals?status=todo'), api('GET', '/questions?status=open'), api('GET', '/tasks'), api('GET', '/insights'), api('GET', '/missions'), api('GET', '/journal?days=90')])
  const { counts } = inbox
  check(inbox.total === sum(Object.values(counts)) && counts.approval === pending.items.length && counts.todo === todo.items.length && counts.question === open.length, `démonstration ${language} : compteurs différents des pages`, { inbox: counts, pending: pending.items.length, todo: todo.items.length, questions: open.length })
  const unread = (insights.items ?? insights).filter(i => i.status === 'new').length
  check(inbox.available.tasks === tasks.filter(task => !['done', 'cancelled'].includes(task.status)).length && inbox.available.advice === unread, `démonstration ${language} : tâches ou conseils mal comptés`, { ...inbox.available, unread })
  // Chaque mission porte sa propre demande, et chaque travail un titre lisible au lieu de la consigne.
  check(new Set(missions.map(m => m.objective)).size >= 3, `démonstration ${language} : demandes identiques`, missions.map(m => [m.title, m.objective]))
  const untitled = journal.runs.filter(run => !run.subject || 'input' in run || /^(#|You are|Task)/.test(run.subject))
  check(journal.runs.length && !untitled.length, `démonstration ${language} : travaux sans titre lisible`, untitled.slice(0, 3))
  if (language === 'ar') check(journal.runs.every(run => /[؀-ۿ]/.test(run.subject)), 'historique arabe : titres dans une autre langue', journal.runs.map(run => run.subject).slice(0, 5))
  ok(`démonstration ${language}`, { name: demo.name, day: state.day, customers, pending: pending.items.length, next: view.next[0].id })
}
