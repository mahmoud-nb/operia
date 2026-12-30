import type { APIRoute } from 'astro'
import { docLinks, entryOf } from '~/lib/docs'
import { loadTeam } from '~/lib/catalog'
import { missionContent } from '~/lib/missions'
import { langPaths, routes, type Lang } from '~/i18n'
import { offerPassages } from '~/lib/offres'

// Index de recherche d'une langue : un passage par titre de section. Pas de service externe.
interface Passage { u: string, p: string, h: string, t: string }

export const getStaticPaths = langPaths

const plain = (text: string) => text
  .replace(/```[\s\S]*?```/g, block => block.replace(/```\w*/g, ' '))
  .replace(/^\|[-| :]+\|$/gm, ' ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/[*_`#>|]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

/** Même règle que les ancres produites par Astro (github-slugger). */
const anchor = (text: string) => plain(text).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-')

export const GET: APIRoute = async ({ props }) => {
  const { lang } = props as { lang: Lang }
  const links = docLinks(lang)
  const passages: Passage[] = []
  for (const link of links) {
    if (link.view) continue
    const body = (await entryOf(link)).body ?? ''
    const sections = body.split(/^(?=#{1,3} )/m)
    for (const section of sections) {
      const [, marks = '', heading = ''] = section.match(/^(#{1,3}) (.+)/) ?? []
      const text = plain(section.replace(/^#{1,3} .+/, ''))
      if (!heading && !text) continue
      passages.push({ u: `${link.href}${marks.length > 1 ? `#${anchor(heading)}` : ''}`, p: link.title, h: marks.length > 1 ? plain(heading) : link.title, t: text })
    }
  }
  const { departments, skills, orchestrator } = await loadTeam(lang)
  const view = (name: string) => links.find(l => l.view === name)!
  for (const agent of [orchestrator, ...departments.flatMap(d => d.agents)]) passages.push({ u: `${view('agents').href}#${agent.name}`, p: view('agents').title, h: agent.title, t: `${agent.role}. ${agent.description}` })
  for (const skill of skills) passages.push({ u: `${view('skills').href}#${skill.name}`, p: view('skills').title, h: skill.title, t: skill.description })
  for (const item of missionContent(lang).items) passages.push({ u: `${view('missions').href}#${item.id}`, p: view('missions').title, h: item.title, t: item.text })
  for (const { id, title, text } of offerPassages(lang)) passages.push({ u: `${routes.pricing[lang]}#${id}`, p: lang === 'fr' ? 'Tarifs' : 'Pricing', h: title, t: text })
  return new Response(JSON.stringify(passages), { headers: { 'content-type': 'application/json; charset=utf-8' } })
}
