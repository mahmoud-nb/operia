import { db } from '../db'
import { ctrOf, interactions, type Metrics } from '../outcomes'

// Résultats réels par modèle : ce que produisent les contenus écrits par chaque modèle
// (réponses aux emails, engagement des publications, clics des pages du site).
//
// Les volumes sont faibles et les situations différentes (canal, période, sujet) :
// chaque résultat est donc comparé à la moyenne de SON business, pour le même type de
// contenu et le même canal, et seulement dans les groupes où au moins deux modèles ont
// produit des contenus mesurés. Un modèle n'est déclaré meilleur ou moins bon qu'avec
// assez de résultats comparables, un écart net et un écart statistiquement probable
// (test binomial, z ≥ 1,64). Sinon, le signal reste « en cours d'évaluation » et ne
// change rien au choix des modèles.

export type ResultVerdict = 'better' | 'worse' | 'neutral' | 'learning'

export interface ResultSignal {
  /** Résultats comparables (groupes où au moins deux modèles ont été mesurés). */
  n: number
  /** Succès obtenus / succès attendus d'après la moyenne de chaque groupe (lissé). */
  lift: number
  /** Écart en nombre d'écarts-types (approximation binomiale). */
  z: number
  verdict: ResultVerdict
  byKind: Record<string, number>
}

/** Résultats comparables nécessaires avant de conclure. */
export const MIN_RESULTS = 10
const SHRINK = 3
const BETTER = 1.2
const WORSE = 0.8
const Z = 1.64

interface Row { businessId: string, kind: string, channel: string, model: string, metrics: Metrics }

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** Succès d'un résultat dans son groupe : réponse obtenue, ou au moins la médiane du groupe. */
function successes(group: Row[]): boolean[] {
  const kind = group[0]!.kind
  if (kind === 'email') return group.map(r => Boolean(r.metrics.replied))
  const value = (r: Row) => (kind === 'page' ? ctrOf(r.metrics) ?? (r.metrics.clicks ?? 0) : interactions(r.metrics))
  const middle = median(group.map(value))
  // Une valeur nulle n'est jamais un succès (évite qu'un groupe sans aucun résultat donne 100 %).
  return group.map(r => value(r) > 0 && value(r) >= middle)
}

export async function resultSignals(): Promise<Map<string, ResultSignal>> {
  const rows = (await db().outcome.findMany({
    where: { status: 'measured', model: { not: '' } },
    select: { businessId: true, kind: true, channel: true, model: true, metrics: true },
  })).map(r => ({ ...r, metrics: (r.metrics ?? {}) as Metrics }))

  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const key = `${row.businessId}|${row.kind}|${row.kind === 'publication' ? row.channel.toLowerCase() : ''}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }

  const acc = new Map<string, { s: number, e: number, v: number, n: number, byKind: Record<string, number> }>()
  for (const group of groups.values()) {
    if (new Set(group.map(r => r.model)).size < 2) continue
    const wins = successes(group)
    const p = wins.filter(Boolean).length / group.length
    group.forEach((row, index) => {
      const entry = acc.get(row.model) ?? { s: 0, e: 0, v: 0, n: 0, byKind: {} }
      entry.s += wins[index] ? 1 : 0
      entry.e += p
      entry.v += p * (1 - p)
      entry.n += 1
      entry.byKind[row.kind] = (entry.byKind[row.kind] ?? 0) + 1
      acc.set(row.model, entry)
    })
  }

  const signals = new Map<string, ResultSignal>()
  for (const [model, { s, e, v, n, byKind }] of acc) {
    const lift = (s + SHRINK) / (e + SHRINK)
    const z = v > 0 ? (s - e) / Math.sqrt(v) : 0
    const verdict: ResultVerdict = n < MIN_RESULTS ? 'learning' : lift >= BETTER && z >= Z ? 'better' : lift <= WORSE && z <= -Z ? 'worse' : 'neutral'
    signals.set(model, { n, lift: Math.round(lift * 100) / 100, z: Math.round(z * 100) / 100, verdict, byKind })
  }
  return signals
}
