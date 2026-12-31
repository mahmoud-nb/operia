import { getCollection } from 'astro:content'
import { LANGS, routes, type Lang, type Text } from '~/i18n'

/** Plan de la documentation. `guide` : fichier du catalogue d'Operia ; `page` : fichier du site ; `view` : page générée. */
interface Source { id: string, slug: Text, title: Text, hint: Text, guide?: Text, page?: string, view?: 'agents' | 'skills' | 'missions' }
export interface DocLink { id: string, slug: string, href: string, group: string, title: string, hint: string, guide?: string, page?: string, view?: Source['view'] }

const PLAN: { title: Text, links: Source[] }[] = [
  {
    title: { fr: 'Commencer', en: 'Get started' },
    links: [
      { id: 'install', slug: { fr: 'installation', en: 'installation' }, page: 'installation', title: { fr: 'Installer Operia', en: 'Install Operia' }, hint: { fr: 'Une commande, puis le navigateur s’ouvre.', en: 'One command, then your browser opens.' } },
      { id: 'start', slug: { fr: 'demarrer', en: 'getting-started' }, guide: { fr: '03-demarrage', en: '03-getting-started' }, title: { fr: 'Démarrer un business', en: 'Start a business' }, hint: { fr: 'Six étapes, ou une démonstration en un clic.', en: 'Six steps, or a demo in one click.' } },
      { id: 'concepts', slug: { fr: 'piliers', en: 'concepts' }, guide: { fr: '01-concepts', en: '01-concepts' }, title: { fr: 'Les piliers d’Operia', en: 'The pillars of Operia' }, hint: { fr: 'Orchestrateur, agents, mémoire, objectifs.', en: 'Orchestrator, agents, memory, goals.' } },
    ],
  },
  {
    title: { fr: 'Travailler avec les agents', en: 'Work with the agents' },
    links: [
      { id: 'governance', slug: { fr: 'gouvernance', en: 'governance' }, guide: { fr: '02-gouvernance', en: '02-governance' }, title: { fr: 'Gouvernance et validations', en: 'Governance and approvals' }, hint: { fr: 'Ce qu’un agent peut faire, et ce qui attend votre accord.', en: 'What an agent may do, and what waits for you.' } },
      { id: 'customise', slug: { fr: 'personnaliser', en: 'customise' }, guide: { fr: '05-personnaliser', en: '05-customise' }, title: { fr: 'Personnaliser et automatiser', en: 'Customise and automate' }, hint: { fr: 'Agents, missions, routines, règles, budget, rapports.', en: 'Agents, workflows, routines, rules, budget, reports.' } },
      { id: 'connectors', slug: { fr: 'connecteurs', en: 'connectors' }, guide: { fr: '04-mcp-claude', en: '04-mcp-claude' }, title: { fr: 'Connecteurs, MCP et Claude', en: 'Connectors, MCP and Claude' }, hint: { fr: 'Brancher vos outils, ou piloter Operia depuis Claude.', en: 'Plug in your tools, or run Operia from Claude.' } },
    ],
  },
  {
    title: { fr: 'À plusieurs', en: 'Work together' },
    links: [
      { id: 'team', slug: { fr: 'equipe', en: 'team' }, guide: { fr: '07-equipe', en: '07-equipe' }, title: { fr: 'Travailler en équipe', en: 'Work as a team' }, hint: { fr: 'Comptes, quatre rôles, adresse interne.', en: 'Accounts, four roles, an internal address.' } },
      { id: 'review', slug: { fr: 'relecture', en: 'client-review' }, guide: { fr: '08-relecture', en: '08-relecture' }, title: { fr: 'Faire relire par un client', en: 'Have a client review content' }, hint: { fr: 'Un lien, sans compte, et vous gardez la décision.', en: 'One link, no account, and the decision stays yours.' } },
    ],
  },
  {
    title: { fr: 'Référence', en: 'Reference' },
    links: [
      { id: 'licence', slug: { fr: 'licence', en: 'licence' }, guide: { fr: '09-licence', en: '09-licence' }, title: { fr: 'Licence et offres', en: 'Licence and plans' }, hint: { fr: 'Ce qui est gratuit, ce qui demande une clé, et comment l’installer.', en: 'What is free, what needs a key, and how to install it.' } },
      { id: 'agents', slug: { fr: 'agents', en: 'agents' }, view: 'agents', title: { fr: 'Les agents', en: 'The agents' }, hint: { fr: 'Mission, compétences et critères de qualité des onze agents et de l’orchestrateur.', en: 'Role, skills and quality criteria of the eleven agents and the orchestrator.' } },
      { id: 'skills', slug: { fr: 'competences', en: 'skills' }, view: 'skills', title: { fr: 'Les compétences', en: 'The skills' }, hint: { fr: 'Les savoir-faire que les agents appliquent.', en: 'The know-how the agents apply.' } },
      { id: 'missions', slug: { fr: 'missions', en: 'workflows' }, view: 'missions', title: { fr: 'Missions, routines et règles', en: 'Workflows, routines and rules' }, hint: { fr: 'Les modèles fournis, étape par étape.', en: 'The templates provided, step by step.' } },
      { id: 'cli', slug: { fr: 'commandes', en: 'command-line' }, page: 'commandes', title: { fr: 'Ligne de commande', en: 'Command line' }, hint: { fr: 'operia start, open, init, db, update, mcp.', en: 'operia start, open, init, db, update, mcp.' } },
      { id: 'data', slug: { fr: 'donnees', en: 'your-data' }, page: 'donnees', title: { fr: 'Vos données', en: 'Your data' }, hint: { fr: 'Où elles sont, ce qui est chiffré, quoi sauvegarder.', en: 'Where it lives, what is encrypted, what to back up.' } },
      { id: 'news', slug: { fr: 'nouveautes', en: 'whats-new' }, guide: { fr: '06-nouveautes', en: '06-whats-new' }, title: { fr: 'Nouveautés', en: 'What’s new' }, hint: { fr: 'Ce qui change d’une version à l’autre.', en: 'What changes from one version to the next.' } },
    ],
  },
]

const sources = PLAN.flatMap(group => group.links)
const localise = (source: Source, group: Text, lang: Lang): DocLink => ({
  id: source.id,
  slug: source.slug[lang],
  href: `${routes.docs[lang]}${source.slug[lang]}/`,
  group: group[lang],
  title: source.title[lang],
  hint: source.hint[lang],
  guide: source.guide && `${lang}/${source.guide[lang]}`,
  page: source.page && `${lang}/${source.page}`,
  view: source.view,
})

export const docGroups = (lang: Lang) => PLAN.map(group => ({ title: group.title[lang], links: group.links.map(link => localise(link, group.title, lang)) }))
export const docLinks = (lang: Lang) => docGroups(lang).flatMap(group => group.links)

/** Adresse d'une page de documentation, par identifiant stable. */
export function docHref(lang: Lang, id: string) {
  const source = sources.find(s => s.id === id)
  if (!source) throw new Error(`Page de documentation inconnue : ${id}`)
  return `${routes.docs[lang]}${source.slug[lang]}/`
}
export const docRoutes = (id: string) => Object.fromEntries(LANGS.map(lang => [lang, docHref(lang, id)])) as Text

export async function entryOf(link: DocLink) {
  const [guides, pages] = await Promise.all([getCollection('guides'), getCollection('pages')])
  const entry = link.guide ? guides.find(g => g.id === link.guide) : pages.find(p => p.id === link.page)
  if (!entry) throw new Error(`Page de documentation introuvable : ${link.guide ?? link.page}`)
  return entry
}

export function neighbours(lang: Lang, id: string) {
  const links = docLinks(lang)
  const index = links.findIndex(link => link.id === id)
  return { previous: links[index - 1], next: links[index + 1] }
}
