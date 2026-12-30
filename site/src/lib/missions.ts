import workflows from '@catalog/workflows.json'
import routines from '@catalog/routines.json'
import hooks from '@catalog/hooks.json'
import { tidy, type Lang, type Text } from '~/i18n'

/** Les titres du catalogue contiennent des paramètres : « Étude ciblée : {{prospect}} » devient « Étude ciblée ». */
const PARAMS: Record<string, Text> = {
  prospect: { fr: 'l’entreprise visée', en: 'the organisation' },
  product: { fr: 'le produit', en: 'the product' },
}
const RHYTHM: Record<string, Text> = {
  manual: { fr: 'À la demande', en: 'On demand' },
  day: { fr: 'Chaque jour', en: 'Every day' },
  week: { fr: 'Chaque semaine', en: 'Every week' },
  month: { fr: 'Chaque mois', en: 'Every month' },
}

export function missionContent(lang: Lang) {
  const read = (value: unknown) => tidy(typeof value === 'string' ? value : String((value as Partial<Text>)?.[lang] ?? ''), lang)
  const clean = (value: unknown) => read(value).replace(/\s*:\s*\{\{\w+\}\}$/, '').replace(/\{\{(\w+)\}\}/g, (_, name: string) => PARAMS[name]?.[lang] ?? '…').trim()

  const missions = workflows.map(w => ({ id: w.id, title: clean(w.title), text: read(w.description), steps: w.steps.map(s => ({ title: clean(s.title), agent: s.agent })) }))
  const recurring = routines.map(r => ({ id: `routine-${r.id.replace(/_/g, '-')}`, title: read(r.name), text: read(r.description), rhythm: RHYTHM[r.every]?.[lang] ?? '', steps: r.steps.map(s => clean(s.title)) }))
  const rules = hooks.map(h => ({ id: `${lang === 'fr' ? 'regle' : 'rule'}-${h.slug}`, title: read(h.name), text: read(h.description) }))
  return { missions, routines: recurring, rules, items: [...missions, ...recurring, ...rules].map(({ id, title, text }) => ({ id, title, text })) }
}
