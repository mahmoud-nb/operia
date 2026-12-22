// Vérifie que la recherche mène au bon endroit avec des mots courants, dans les trois langues,
// et que les anciens noms du menu fonctionnent encore.
// Usage : node scripts/check-nav.mjs
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url)
const load = file => jiti.import(pathToFileURL(path.join(root, 'app', file)).href)
const { matchRank } = await load('utils/match.ts')
const { DAILY_NAV, SETUP_NAV, DOCS_NAV, SHORTCUTS } = await load('composables/useNavigation.ts')

/** Mot tapé → rubrique ou raccourci attendu parmi les trois premiers résultats. */
const EXPECTED = {
  fr: {
    'client': 'pipeline', 'prospects': 'pipeline', 'relancer': 'pipeline', 'pipeline': 'pipeline', 'publier': 'approvals', 'post linkedin': 'approvals', 'validations': 'approvals', 'objectif': 'goals', 'résultats': 'results', 'coût': 'costs', 'budget': 'costs', 'dépenses': 'costs',
    'prix': 'memory', 'tarifs': 'memory', 'mes concurrents': 'memory', 'mémoire': 'memory', 'tâches': 'tasks', 'roadmap': 'tasks', 'rapport': 'deliverables', 'étude': 'deliverables', 'opportunités': 'advisor', 'clé api': 'models', 'langue': 'language', 'automatiser': 'automation', 'workflow': 'templates',
    'organigramme': 'orgchart', 'agent studio': 'agents', 'compétences': 'agents', 'gmail': 'connectors', 'journal': 'activity', 'erreurs': 'activity', 'aide': 'docs', 'poser une question': 'chat', 'sauvegarde': 'settings',
  },
  en: {
    'client': 'pipeline', 'leads': 'pipeline', 'follow up': 'pipeline', 'pipeline': 'pipeline', 'publish': 'approvals', 'approvals': 'approvals', 'goals': 'goals', 'results': 'results', 'cost': 'costs', 'budget': 'costs', 'spending': 'costs', 'price': 'memory', 'my competitors': 'memory', 'memory': 'memory',
    'tasks': 'tasks', 'roadmap': 'tasks', 'report': 'deliverables', 'opportunities': 'advisor', 'api key': 'models', 'language': 'language', 'automate': 'automation', 'workflow': 'templates', 'agent studio': 'agents', 'skills': 'agents', 'gmail': 'connectors', 'activity log': 'activity', 'errors': 'activity', 'help': 'docs', 'backup': 'settings',
  },
  ar: {
    'عميل': 'pipeline', 'مبيعات': 'pipeline', 'نشر': 'approvals', 'منشور': 'approvals', 'هدف': 'goals', 'نتائج': 'results', 'تكلفة': 'costs', 'ميزانية': 'costs', 'سعر': 'memory', 'المنافسون': 'memory', 'الذاكرة': 'memory', 'مهام': 'tasks', 'خارطة الطريق': 'tasks', 'تقرير': 'deliverables', 'فرصة': 'advisor', 'مفتاح': 'models', 'لغة': 'language', 'قاعدة': 'automation', 'وكيل': 'agents', 'مساعدة': 'docs',
  },
}
/** Demandes complètes : elles vont à l'orchestrateur, pas à une page. */
const SENTENCES = {
  fr: ['Trouve-moi dix boutiques revendeuses à Lyon', 'Écris un message pour souhaiter la bonne année'],
  en: ['Find ten independent retailers in Leeds', 'Write a message to wish everyone a happy new year'],
  ar: ['ابحث لي عن عشرة متاجر في الدار البيضاء'],
}

const problems = []
for (const [locale, cases] of Object.entries(EXPECTED)) {
  const messages = await load(`i18n/${locale}/index.ts`)
  const { nav } = messages.default ?? messages
  const entries = [
    ...[...DAILY_NAV, ...SETUP_NAV, DOCS_NAV].map(({ id }) => ({ id, label: nav[id], keywords: nav.keywords[id] })),
    ...SHORTCUTS.map(({ id }) => ({ id, ...nav.shortcuts[id] })),
  ]
  const missing = entries.filter(entry => !entry.label || !entry.keywords).map(entry => entry.id)
  if (missing.length) problems.push(`[${locale}] nom ou mots de recherche absents : ${missing.join(', ')}`)
  const search = query => entries.map(entry => ({ id: entry.id, rank: matchRank(query, entry.label, entry.keywords) })).filter(entry => entry.rank >= 0).sort((a, b) => a.rank - b.rank).map(entry => entry.id)
  for (const [query, expected] of Object.entries(cases)) {
    const found = search(query)
    if (!found.slice(0, 3).includes(expected)) problems.push(`[${locale}] « ${query} » : ${expected} attendu, obtenu ${found.join(', ') || 'rien'}`)
  }
  for (const sentence of SENTENCES[locale]) if (search(sentence).length) problems.push(`[${locale}] « ${sentence} » devrait aller à l'orchestrateur, pas à ${search(sentence).join(', ')}`)
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`Recherche : ${Object.values(EXPECTED).reduce((n, cases) => n + Object.keys(cases).length, 0)} mots courants mènent au bon endroit.`)
