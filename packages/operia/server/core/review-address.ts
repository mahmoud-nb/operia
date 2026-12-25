import path from 'node:path'
import { jsonFile } from './json-file'
import { dataDir } from './paths'

// Adresse publique des liens de relecture envoyés aux clients. À cette adresse, Operia ne
// répond que par la page de relecture (voir server/middleware/guard.ts) : ni l'interface,
// ni l'API, ni MCP. Elle décrit l'installation, pas les données : elle vit donc dans un
// fichier du workspace (data/reviews.json) et ne suit pas la base quand on en change.

const store = jsonFile<string>(() => path.join(dataDir(), 'reviews.json'), (content) => {
  try {
    return { value: String(JSON.parse(content ?? '{}').address ?? '') }
  }
  catch {
    // Illisible : les liens ne s'ouvrent plus à cette adresse, rien d'autre n'y devient accessible.
    return { value: '' }
  }
})

export const reviewAddress = (): string => store.load()
export const saveReviewAddress = (address: string): void => store.save(address)
export const isReviewHost = (host: string): boolean => Boolean(reviewAddress()) && new URL(reviewAddress()).host === host.toLowerCase()
