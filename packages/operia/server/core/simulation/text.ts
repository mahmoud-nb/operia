// Outils de texte de la simulation : tirage reproductible, découpage des réponses de
// l'utilisateur en éléments, repérage d'un prix ou d'un lieu. Aucun modèle, aucun réseau.

/** Empreinte stable d'un texte (FNV-1a) : même entrée, même simulation. */
export function hash(value: string): number {
  let h = 0x811C9DC5
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function random(seed: string): () => number {
  let a = hash(seed)
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

export const between = (rnd: () => number, min: number, max: number) => Math.round(min + rnd() * (max - min))
export const pickFrom = <T>(rnd: () => number, list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!

/** Coupe à la limite d'un mot : jamais « livrai… » au milieu d'un nom. */
export function clip(value: string, max = 60): string {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max + 1)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.5 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s,;:–—-]+$/, '')
}

/** Première phrase d'un texte, sans ponctuation finale. */
export function firstSentence(value: string, max = 160): string {
  const sentence = value.split(/(?<=[.!?؟])\s|\n/)[0]?.trim() ?? ''
  return clip(sentence || value, max).replace(/[.\s]+$/, '')
}

const LEADING = /^(?:(?:et|and|or|ou|aussi|also|mainly|surtout|principalement|notamment|comme|like|such as|par exemple|e\.g\.)\s+|(?:nos|vos|mes|our|my|your)\s+(?:clients?|customers?|concurrents?|competitors?)\s+(?:sont|are)\s+|(?:les|des|le|la|un|une|the|some|a|an)\s+|(?:l|d)['’]\s*)+/i
const LEADING_AR = /^(?:مثل|أيضا|أيضًا|خصوصا|خصوصًا|منها)\s+/
/** Début de proposition : la suite explique, elle ne nomme pas un nouvel élément. */
const CLAUSE = /^(?:qui|que|dont|car|parce|mais|avec|sans|pour|afin|ils?|elles?|nous|on|je|c['’]est|who|that|which|because|but|with|without|so|they|we|i|it)\b/i

export const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase() + value.slice(1)

/**
 * Éléments cités dans une réponse : « Les grossistes comme Metro, les boulangeries
 * industrielles et les chaînes » → trois éléments. Les phrases d'explication sont
 * laissées dans le résumé, elles ne deviennent pas des noms.
 */
export function listItems(answer: string, opts: { max?: number, length?: number } = {}): string[] {
  const max = opts.max ?? 5
  const length = opts.length ?? 60
  const lines = answer.split(/\n+/).map(line => line.replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, '').trim()).filter(Boolean)
  // Liste à puces : une ligne par élément. Sinon, la première phrase porte l'énumération.
  const bulleted = lines.length > 1
  const source = bulleted ? lines : [lines[0]?.split(/(?<=[.!?؟])\s/)[0] ?? '']
  const parts = bulleted
    ? source.map(line => line.split(/\s[–—:-]\s|:\s/)[0]!)
    : source.flatMap(line => line
        // Les parenthèses précisent un élément : leurs virgules ne séparent rien.
        .replace(/\([^)]*\)/g, group => group.replace(/,/g, '‚'))
        .split(/\s*[,;،؛]\s*|\s+(?:et|and|ou|or|puis)\s+|\s+و(?=\p{L})/u))
  const items: string[] = []
  for (const part of parts) {
    // « Les grossistes comme Metro » : le nom propre est plus utile que la catégorie.
    const example = part.match(/\b(?:comme|like|such as|par exemple)\s+(\p{Lu}[\p{L}\p{N}&'’. -]+)$/u)?.[1]
    const text = (example ?? part)
      .replace(/‚/g, ',')
      .replace(LEADING_AR, '')
      .replace(LEADING, '')
      .replace(/[.!?؟\s]+$/, '')
      .trim()
    if (text.length < 2 || CLAUSE.test(text)) continue
    const name = capitalize(clip(text, length))
    if (!items.some(item => item.toLowerCase() === name.toLowerCase())) items.push(name)
    if (items.length >= max) break
  }
  return items.length ? items : [capitalize(clip(firstSentence(answer), length))].filter(Boolean)
}

/** Prix cités dans un texte, tels qu'écrits (« 480 € par mois », « à partir de $29 »). */
export function prices(text: string): string[] {
  const found = text.match(/(?:[$£€]\s?\d[\d\s.,]*|\d[\d\s.,]*\s?(?:€|euros?|\$|£|dollars?|USD|EUR|MAD|DH|د\.م|درهم|ريال|دولار|يورو))(?:\s?(?:\/|par|per|a|an)\s?(?:mois|month|an|year|jour|day|semaine|week|heure|hour|user|utilisateur|unité|unit|شهر))?/giu) ?? []
  return [...new Set(found.map(price => price.replace(/\s+/g, ' ').trim().replace(/[.,]$/, '')))]
}

/** Montant d'un prix, pour les simulations chiffrées. */
export function amountOf(text: string): number | null {
  const price = prices(text)[0]
  if (!price) return null
  const digits = price.replace(/[^\d.,]/g, '').replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.')
  const value = Number.parseFloat(digits)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** Lieu cité dans l'activité : « à Lyon », « de Marseille », « in Austin », « في الرباط ». */
export function placeOf(text: string): string {
  const latin = text.match(/(?:^|[\s(,])(?:à|en|de|du|in|near|sur|autour de|around)\s+(\p{Lu}[\p{L}’'-]+(?:[\s-]\p{Lu}[\p{L}’'-]+)*)/u)?.[1]
  if (latin) return latin
  return text.match(/(?:في|بمدينة)\s+(?:مدينة\s+)?([؀-ۿ]{3,})/)?.[1] ?? ''
}
