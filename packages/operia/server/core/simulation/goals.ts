import { capitalize, listItems } from './text'

// Objectifs donnés par l'utilisateur (« Signer six restaurants en trois mois ») : le plan
// proposé reprend ses mots, son chiffre et son délai, au lieu d'un objectif type.

type Kind = 'prospects' | 'customers' | 'posts'
export interface Wish { name: string, kind: Kind | null, target: string, days: number | null }
type Goal = { name: string, metric: string, target: string, deadline: string }

const WORDS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20, trente: 30, cinquante: 50, cent: 100,
  one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, hundred: 100,
  ثلاثة: 3, ثلاث: 3, أربعة: 4, أربع: 4, خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, ثمانية: 8, ثماني: 8, تسعة: 9, تسع: 9, عشرة: 10, عشر: 10, عشرين: 20, عشرون: 20,
}
const NUMBER = `\\d[\\d\\s.,]*|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')}`
const UNITS: [RegExp, number][] = [
  [/^(?:jour|day|يوم|أيام)/i, 1],
  [/^(?:semaine|week|أسبوع|أسابيع)/i, 7],
  [/^(?:mois|month|شهر|أشهر|شهور)/i, 30],
  [/^(?:an|année|year|سنة|سنوات)/i, 365],
]
const DELAY = new RegExp(`(?:^|\\s)(?:(?:en|dans|sous|sur|d[’']ici|within|in|over|خلال|في)\\s+)?(${NUMBER})\\s*((?:prochaine?s?|next)\\s+)?(jours?|days?|semaines?|weeks?|mois|months?|ans?|années?|years?|يوم\\S*|أيام|أسبوع\\S*|أسابيع|أشهر|شهر\\S*|شهور|سنة|سنوات)(?=$|[\\s.,;])`, 'iu')
const COUNT = new RegExp(`(?:^|\\s)(${NUMBER})(?=$|[\\s%€$£.,;])\\s?(%|€|\\$|£|euros?|dollars?|درهم)?`, 'iu')

const KINDS: [Kind, RegExp][] = [
  ['prospects', /prospect|\bleads?\b|محتمل/i],
  ['posts', /publi|\bposts?\b|article|منشور/i],
  ['customers', /sign|client|customer|contrat|contract|restaurants?\b|وق[ّ]?ع|توقيع|عميل|عملاء|زبائن|زبون|عقد|عقود/i],
]

const valueOf = (raw: string) => WORDS[raw.trim().toLowerCase()] ?? Number(raw.replace(/[\s.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.').trim())

export function statedGoals(answer: string): Wish[] {
  return listItems(answer, { max: 3, length: 80 }).map((name) => {
    const delay = name.match(DELAY)
    const unit = delay ? UNITS.find(([re]) => re.test(delay[3]!))?.[1] : undefined
    // Le délai contient souvent le seul autre chiffre de la phrase : il est lu puis retiré.
    const rest = delay ? name.replace(delay[0], ' ') : name
    const count = rest.match(COUNT)
    const value = count ? valueOf(count[1]!) : Number.NaN
    const sized = Number.isFinite(value) && value > 0
    const measured = Boolean(count?.[2])
    return {
      name: capitalize(name),
      kind: measured ? null : KINDS.find(([, words]) => words.test(rest))?.[0] ?? null,
      target: sized ? `${value}${count![2] ? ` ${count![2]}` : ''}` : '',
      days: delay && unit ? Math.round(valueOf(delay[1]!) * unit) || null : null,
    }
  })
}

/** Place des objectifs types dans la proposition de chaque langue (positionnement, prospects, clients, rythme). */
const PLACE: Record<Kind, number> = { prospects: 1, customers: 2, posts: 3 }

/** Un objectif déjà formulé remplace l'objectif type de même nature ; un autre passe en tête. */
export function mergeGoals(goals: Goal[], wishes: Wish[]): Goal[] {
  const merged = [...goals]
  const own: Goal[] = []
  for (const wish of wishes) {
    const base = goals[wish.kind ? PLACE[wish.kind] : 2]!
    const goal = { name: wish.name, metric: wish.kind ? base.metric : '', target: wish.target || (wish.kind ? base.target : ''), deadline: wish.days ? base.deadline.replace(/\d+/, String(wish.days)) : base.deadline }
    if (wish.kind && merged[PLACE[wish.kind]] === base) merged[PLACE[wish.kind]] = goal
    else own.push(goal)
  }
  return [...own, ...merged].slice(0, 5)
}
