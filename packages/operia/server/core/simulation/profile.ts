import { db } from '../db'
import { scoreboard } from '../indicators'
import { tl } from '../i18n'
import { completeness } from '../memory'
import { interactions, type Metrics } from '../outcomes'
import { stageOf } from '../pipeline'
import { statedGoals } from './goals'
import { packOf } from './packs'
import { firstSentence, placeOf, prices } from './text'
import type { Profile, SectorId } from './types'

// Profil du business pour la simulation : tout ce que l'utilisateur a réellement dit ou
// saisi (mémoire, pipeline, objectifs, résultats). Les exemples du secteur ne comblent
// que les manques, et ces manques sont signalés dans les livrables.

const SECTOR_WORDS: [SectorId, RegExp][] = [
  ['software', /logiciel|saas|application|plateforme|platform|software|\bapp\b|\bapi\b|développ(?:e|eur)|developer|cloud|برمج|تطبيق|منصة/i],
  ['food', /boulang|pâtiss|patiss|traiteur|épicerie|epicerie|chocolat|torréf|torref|café|\bthé\b|brasserie artisanale|bakery|pastry|caterer|grocery|coffee|\btea\b|\bfood\b|مخبز|حلويات|قهوة|شاي|تموين|أغذية/i],
  ['hospitality', /restaurant|hôtel|hotel|gîte|gite|chambre d.hôte|tourisme|voyage|camping|tourism|travel|\bbar\b|مطعم|فندق|سياح|سفر/i],
  ['wellness', /coiffur|beauté|beaute|esthéti|institut|spa\b|massage|yoga|fitness|sport|santé|kiné|dentist|clinique|bien-être|hair|beauty|wellness|health|clinic|gym|صالون|تجميل|رياض|صحة|عيادة/i],
  ['trades', /plomb|électric|electric|menuis|maçon|macon|peintre|chauffag|couvreur|artisan du bâtiment|rénovation|renovation|construction|bâtiment|garage|nettoyage|jardin|plumb|carpent|builder|cleaning|landscap|سباك|كهرباء|نجار|بناء|ترميم|تنظيف/i],
  ['agency', /agence|studio|communication|marketing|graphis|design|sites? (?:web|internet|vitrine)|websites?|web ?design|مواقع|publicité|vidéo|video|photograph|agency|branding|advertis|وكالة|تصميم|تسويق|إعلان|تصوير/i],
  ['consulting', /conseil|consult|formation|formateur|coach|accompagnement|expert|cabinet|audit|juridique|comptab|training|advis|lawyer|accountant|استشار|تدريب|مكتب محاسبة|محام/i],
  ['retail', /boutique|e-?commerce|vente en ligne|magasin|vêtement|bijou|librairie|fleur|cosmétique|\bshop\b|store|online sale|clothing|jewel|bookshop|florist|متجر|بيع|ملابس|مجوهرات/i],
]
const TEMPLATE_SECTOR: Record<string, SectorId> = { agency: 'agency', consulting: 'consulting', ecommerce: 'retail', local: 'food', saas: 'software' }

/** L'activité s'adresse-t-elle à des organisations ? Décide des prospects et de l'équipe proposée. */
const B2B = /professionnel|entreprise|\bpros?\b|b2b|\bpme\b|\btpe\b|\beti\b|commerçant|commerces?\b|e-commerçant|agences?\b|restaurants?\b|restaurateur|hôtels?\b|hotels?\b|bureaux|cabinets?\b|éditeurs?|collectivité|mairies?|écoles?|cliniques?|industriel|startups?|développeurs?|business(?:es)?\b|compan(?:y|ies)|offices?\b|\bteams?\b|agenc(?:y|ies)|publishers?|developers?|schools?|clinics?|boutiques\b|magasins\b|concept[- ]?stores?\b|épiceries\b|librairies\b|shops\b|stores\b|شركات|مؤسسات|مطاعم|فنادق|مكاتب|وكالات|متاجر|مدارس/i

/** Ce qui suit « pour », « livre », « accompagne »… désigne les clients, pas le métier. */
const SERVES = /(?:^|[\s,])(?:pour|auprès|aux?|destiné\S*|livr\S+|fourni\S*|équip\S+|accompagn\S+|aid\S+|for|to|serv\S+|suppl\S+|help\S*|deliver\S*|لفائدة|لصالح)\s|\sلل/i

/** Vendre par des revendeurs, c'est vendre à des organisations. Au pluriel : « revendeur de vélos » est un métier. */
const RESELLERS = /revendeu(?:rs|ses)\b|distributeurs\b|détaillants\b|grossistes\b|points de vente partenaires|resellers\b|retailers\b|wholesalers?\b|distributors\b|stockists\b|موزّ?ع(?:ين|ون)|تجار الجملة|تجار التجزئة/i
/** « Notre entreprise », « my shop »… désigne l'utilisateur, pas ses clients. */
const OWN = /(?<!\p{L})(?:mon|ma|mes|notre|nos|my|our)\s+(?:propres?\s+|own\s+)?[\p{L}-]+/giu

export function sellsToBusinesses(activity: string, segments: string[] = []): boolean {
  if (segments.length) return segments.some(segment => B2B.test(segment) || RESELLERS.test(segment))
  const text = activity.replace(OWN, ' ')
  const at = text.search(SERVES)
  return RESELLERS.test(text) || (at >= 0 && B2B.test(text.slice(at)))
}

/** « Trouver trois boutiques », « signer des restaurants » : un verbe de conquête, puis une organisation dans la même phrase. */
const WINS = /(?<!\p{L})(?:trouv|sign|convain|convaincre|démarch|demarch|recrut|gagn|conqu|décroch|nouve|prospect|find|win|sign|reach|land|new|recruit|إيجاد|العثور|كسب|توقيع|جدد|جديدة)[\p{L}]*([^.;:!?،\n]{0,60})/giu
const PROSPECTING = /(?<!\p{L})(?:prospects?|prospection|prospecter|démarcher|démarchage|b2b|cold (?:e-?mail|call)\p{L}*|outreach|عملاء محتملين|العملاء المحتملين)(?!\p{L})/iu

/** Un objectif demande-t-il d'aller chercher des organisations (clients professionnels, revendeurs, partenaires) ? */
export function seeksBusinesses(...goals: string[]): boolean {
  return goals.some((goal) => {
    const text = goal.replace(OWN, ' ')
    return PROSPECTING.test(text) || RESELLERS.test(text) || [...text.matchAll(WINS)].some(match => B2B.test(match[1]!))
  })
}

export function sectorOf(activity: string, template = ''): SectorId {
  // Ce que vend l'entreprise se lit avant « pour » : « pain au levain pour les hôtels » est une boulangerie.
  const head = activity.split(/\b(?:pour|auprès|destiné|for|serving)\b|لصالح|لفائدة/i)[0]!
  const read = (text: string) => SECTOR_WORDS.find(([, words]) => words.test(text))?.[0]
  // Le template choisi passe avant la suite de la phrase, qui décrit surtout les clients (« local » est trop large pour cela).
  const chosen = template === 'local' ? undefined : TEMPLATE_SECTOR[template]
  return read(head) ?? chosen ?? read(activity) ?? TEMPLATE_SECTOR[template] ?? 'generic'
}

export const isEdgeQuestion = (question: string) => /avantage|différen|differen|distingu|advantage|better|unique|stand out|مزايا|ميزة|يميّ?ز/i.test(question)

export async function loadProfile(businessId: string, language: string): Promise<Profile> {
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const pack = packOf(language)
  const [entities, questions, tasks, agents, approvals, outcomes, state, board] = await Promise.all([
    db().entity.findMany({ where: { businessId, status: { not: 'archived' } }, orderBy: { createdAt: 'asc' } }),
    db().question.findMany({ where: { businessId }, orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }] }),
    db().task.findMany({ where: { businessId, status: 'todo', missionId: null }, orderBy: [{ priority: 'asc' }, { order: 'asc' }] }),
    db().agent.findMany({ where: { businessId, enabled: true, slug: { not: 'orchestrator' } }, select: { slug: true, name: true, mission: true } }),
    db().approval.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, select: { title: true, type: true, status: true, payload: true, missionId: true } }),
    db().outcome.findMany({ where: { businessId, status: 'measured' }, select: { kind: true, metrics: true } }),
    completeness(businessId),
    scoreboard(businessId),
  ])

  const sector = sectorOf(business.activity, business.template)
  const sample = pack.sectors[sector]
  const names = (...types: string[]) => entities.filter(e => types.includes(e.type)).map(e => e.name)
  const data = (e: (typeof entities)[number]) => (e.data ?? {}) as Record<string, any>
  const priceOf = (e: (typeof entities)[number]) => String(data(e).pricing ?? data(e).price ?? data(e).prix ?? prices(`${e.name} ${e.summary}`)[0] ?? '')

  const offers = entities.filter(e => ['offer', 'service', 'product'].includes(e.type)).map(e => ({ name: e.name, price: priceOf(e) }))
  // Une offre porte rarement le nom de l'entreprise : on préfère une offre nommée.
  const named = offers.find(o => o.name !== business.name && o.name !== business.brand)
  const pricing = questions.find(q => q.status === 'answered' && q.topic === 'offer')?.answer ?? ''
  const segments = names('segment')
  const competitors = names('competitor')
  const edgeAnswer = questions.find(q => q.status === 'answered' && isEdgeQuestion(q.question))?.answer ?? ''
  const price = named?.price || offers.find(o => o.price)?.price || prices(pricing)[0] || ''

  const metrics = (kind: string) => outcomes.filter(o => o.kind === kind).map(o => (o.metrics ?? {}) as Metrics)
  const emails = metrics('email')
  const posts = metrics('publication')
  return {
    id: business.id,
    name: business.brand || business.name,
    activity: business.activity,
    language,
    sector,
    place: placeOf(business.activity),
    b2b: sellsToBusinesses(business.activity, segments),
    offer: named?.name ?? sample.offer,
    price: price || sample.price,
    offers,
    segments: segments.length ? segments : [...sample.segments],
    competitors: competitors.length ? competitors : [...sample.rivals],
    edge: edgeAnswer ? firstSentence(edgeAnswer, 180) : sample.edge,
    assumed: { segments: !segments.length, competitors: !competitors.length, edge: !edgeAnswer, price: !price },
    missing: state.checks.filter(c => !c.ok).map(c => tl(language, `checks.${c.id.replace('.', '_')}.label`)),
    completeness: state.score,
    goals: board.goals.map(g => ({ name: g.name, current: g.current, target: g.link.targetValue, status: g.status })),
    indicators: board.indicators.map(i => ({ id: i.id, name: i.name, value: i.value, manual: i.source === 'manual' })),
    prospects: entities
      .filter(e => e.type === 'prospect' || e.stage)
      .map(e => ({ id: e.id, name: e.name, stage: stageOf(e), score: typeof data(e).score === 'number' ? data(e).score : null, summary: e.summary, data: data(e), stageAt: e.stageAt }))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
    posts: approvals.filter(a => a.type === 'publication').length,
    wishes: questions.filter(q => q.status === 'answered' && q.topic === 'goals').flatMap(q => statedGoals(q.answer ?? '')).slice(0, 3),
    pendingApprovals: approvals.filter(a => a.status === 'pending').map(a => a.title),
    awaiting: approvals.filter(a => a.type === 'email' && ['pending', 'approved', 'failed'].includes(a.status)).map(a => ({ target: String((a.payload as any)?.target ?? ''), missionId: a.missionId })),
    sent: approvals.filter(a => a.type === 'email' && ['executed', 'done_manually'].includes(a.status)).reduce<Record<string, number>>((all, a) => {
      const target = String((a.payload as any)?.target ?? '')
      return { ...all, [target]: (all[target] ?? 0) + 1 }
    }, {}),
    openQuestions: questions.filter(q => q.status === 'open').map(q => q.question),
    openTasks: tasks.map(task => ({ title: task.title, agent: task.agentSlug, horizon: task.horizon })),
    team: agents,
    results: {
      posts: posts.length,
      interactions: posts.reduce((sum, m) => sum + (interactions(m) ?? 0), 0),
      emails: emails.length,
      replies: emails.filter(m => m.replied).length,
      meetings: emails.filter(m => m.meeting).length,
    },
  }
}
