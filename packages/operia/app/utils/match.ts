// Recherche dans les pages et les raccourcis : tolère les accents, les pluriels et
// les petits mots, et accepte des mots courants (« publier », « prix ») en plus du nom affiché.

/** Mots sans valeur pour la recherche, dans les trois langues de l'interface. */
const STOP = new Set([
  'des', 'les', 'mes', 'mon', 'une', 'aux', 'sur', 'par', 'pour', 'avec', 'dans', 'nos', 'vos', 'est', 'que', 'qui', 'quel', 'quels', 'quelle', 'comment', 'voir', 'ou',
  'the', 'my', 'our', 'for', 'and', 'with', 'how', 'what', 'where', 'which', 'see', 'are', 'does',
  'في', 'من', 'على', 'الى', 'عن', 'مع', 'كيف', 'ما', 'هل', 'اين',
])

export function normalizeText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036F\u064B-\u0655\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
}

const words = (value: string) => normalizeText(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(word => word.replace(/^ال(?=.{3})/, ''))

/** Un mot tapé correspond au début d'un mot connu, ou l'inverse pour un pluriel ou une terminaison. */
const same = (typed: string, known: string) => known.startsWith(typed) || (known.length >= 4 && typed.startsWith(known) && typed.length - known.length <= 2)
  || (typed.endsWith('ies') && known === `${typed.slice(0, -3)}y`)

/** Rang d'un résultat (0 = meilleur), ou -1 si la recherche ne correspond pas. */
export function matchRank(query: string, label: string, keywords = ''): number {
  const q = normalizeText(query.trim())
  if (!q) return 0
  const name = normalizeText(label)
  if (name.startsWith(q)) return 0
  if (name.includes(q)) return 1
  const typed = words(query).filter(word => word.length > 2 && !STOP.has(word))
  if (!typed.length) return -1
  const inName = words(label)
  const known = [...inName, ...words(keywords)]
  if (!typed.every(word => known.some(other => same(word, other)))) return -1
  return typed.every(word => inName.some(other => same(word, other))) ? 2 : 3
}
