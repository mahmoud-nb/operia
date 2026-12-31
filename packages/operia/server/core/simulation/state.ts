import { db } from '../db'

// Réglage où la simulation garde l'avancement d'un business (voir world.ts).

const PREFIX = 'simulation.'
export const worldKey = (businessId: string): string => `${PREFIX}${businessId}`

/** Business créés par « Voir une démonstration ». */
export async function demoBusinesses(): Promise<Set<string>> {
  const rows = await db().setting.findMany({ where: { key: { startsWith: PREFIX } } })
  return new Set(rows.filter(row => (row.value as { demo?: boolean } | null)?.demo).map(row => row.key.slice(PREFIX.length)))
}
