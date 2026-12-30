import { getCollection } from 'astro:content'
import { tidy, type Lang, type Text } from '~/i18n'

/** Métiers, dans l'ordre de la portée. L'ordre des agents fixe aussi leur faisceau de cordes (1 à 11). */
export const DEPARTMENTS: { id: string, name: Text, agents: string[] }[] = [
  { id: 'sales', name: { fr: 'Ventes', en: 'Sales' }, agents: ['lead-researcher', 'account-analyst', 'prospecting-agent'] },
  { id: 'marketing', name: { fr: 'Marketing', en: 'Marketing' }, agents: ['content-strategist', 'social-media-manager', 'seo-specialist'] },
  { id: 'product', name: { fr: 'Produit', en: 'Product' }, agents: ['market-analyst', 'product-strategist'] },
  { id: 'productivity', name: { fr: 'Productivité', en: 'Productivity' }, agents: ['planner'] },
  { id: 'finance', name: { fr: 'Finance', en: 'Finance' }, agents: ['finance-analyst'] },
  { id: 'it', name: { fr: 'Technique', en: 'IT' }, agents: ['tech-advisor'] },
]

export const TIERS: Record<string, Text> = {
  reasoning: { fr: 'Niveau raisonnement', en: 'Reasoning tier' },
  balanced: { fr: 'Niveau équilibré', en: 'Balanced tier' },
  fast: { fr: 'Niveau rapide', en: 'Fast tier' },
}

export async function loadTeam(lang: Lang) {
  const agents = (await getCollection(lang === 'fr' ? 'agentsFr' : 'agentsEn')).map(({ data }) => ({
    ...data,
    title: tidy(data.title, lang),
    role: tidy(data.role, lang),
    description: tidy(data.description, lang),
    criteria: data.criteria.map(c => tidy(c, lang)),
  }))
  const skills = (await getCollection(lang === 'fr' ? 'skillsFr' : 'skillsEn')).map(({ data }) => ({ ...data, title: tidy(data.title, lang), description: tidy(data.description, lang) }))
  const agentOf = (name: string) => {
    const agent = agents.find(a => a.name === name)
    if (!agent) throw new Error(`Agent absent du catalogue (${lang}) : ${name}`)
    return { ...agent, skillTitles: agent.skills.map(s => skills.find(k => k.name === s)?.title ?? s) }
  }
  let index = 0
  const departments = DEPARTMENTS.map(d => ({ id: d.id, name: d.name[lang], agents: d.agents.map(name => ({ ...agentOf(name), index: ++index })) }))
  // Un agent ajouté au catalogue doit apparaître ici aussi : la construction le rappelle.
  if (index + 1 !== agents.length) throw new Error(`Le catalogue (${lang}) compte ${agents.length} agents, le site en présente ${index + 1} : complétez DEPARTMENTS (src/lib/catalog.ts).`)
  return { orchestrator: agentOf('orchestrator'), departments, skills, agents }
}
