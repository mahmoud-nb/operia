import { createHash } from 'node:crypto'

// Outils de texte partagés : découpage en mots (français, anglais, arabe),
// découpage en extraits et empreintes.

const STOP = new Set([
  'les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'par', 'que', 'qui', 'est', 'aux', 'nos', 'notre', 'vos', 'votre', 'ses', 'son', 'ces', 'cette', 'quel', 'quelle', 'quels', 'quelles', 'sont', 'pas', 'plus',
  'the', 'and', 'for', 'with', 'our', 'your', 'are', 'what', 'which', 'this', 'that', 'from', 'how', 'who', 'has', 'have',
  'من', 'في', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'التي', 'الذي', 'ما', 'هل',
])

/** Mots significatifs : minuscules, sans accents ni voyelles arabes, sans mots vides. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ًͯ-ٟ]/g, '')
    .split(/[^a-z0-9ء-ي]+/)
    .filter(token => token.length > 2 && !STOP.has(token))
}

export function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

/** Découpe un texte brut en extraits d'environ `size` caractères, avec recouvrement. */
export function chunkText(text: string, size = 1200, overlap = 150): string[] {
  const clean = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!clean) return []
  if (clean.length <= size) return [clean]
  const out: string[] = []
  let start = 0
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size)
    if (end < clean.length) {
      // Coupe de préférence sur un paragraphe, sinon sur une phrase, sinon sur un espace.
      const window = clean.slice(start, end)
      const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '), window.lastIndexOf('؟ '), window.lastIndexOf('? '))
      if (cut > size * 0.5) end = start + cut + 1
      else {
        const space = window.lastIndexOf(' ')
        if (space > size * 0.5) end = start + space
      }
    }
    out.push(clean.slice(start, end).trim())
    if (end >= clean.length) break
    start = Math.max(end - overlap, start + 1)
  }
  return out.filter(Boolean)
}

/** Découpe un document Markdown par titres, puis par taille. Chaque extrait garde son titre. */
export function chunkMarkdown(markdown: string, size = 1200): { heading: string, text: string }[] {
  const out: { heading: string, text: string }[] = []
  let heading = ''
  let buffer: string[] = []
  const flush = () => {
    const body = buffer.join('\n').trim()
    buffer = []
    if (!body) return
    for (const piece of chunkText(body, size)) out.push({ heading, text: piece })
  }
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const match = /^#{1,4}\s+(.+?)\s*#*$/.exec(line)
    if (match) {
      flush()
      heading = match[1]!.trim()
      continue
    }
    buffer.push(line)
  }
  flush()
  return out
}

/**
 * JSON à clés triées : deux valeurs égales donnent le même texte, quel que soit
 * l'ordre des clés (PostgreSQL et MySQL réordonnent les objets JSON enregistrés).
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
    : item)
}
