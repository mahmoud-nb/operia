import { observations } from './compare'
import { TIERS, getRouting, type Resolved, type Tier } from './index'
import { candidates, getPolicy, rank, resolveModel } from './router'

// Plan de routage présenté à l'utilisateur : pour chaque niveau, le modèle retenu,
// pourquoi, la chaîne de repli et les modèles possibles, plus des conseils
// contextuels (codes traduits par l'interface).

export interface Hint {
  id: string
  params?: Record<string, unknown>
}

function view(resolved: Resolved) {
  return {
    ref: resolved.ref ?? `${resolved.provider.id}:${resolved.model}`,
    provider: resolved.provider.id,
    providerName: resolved.providerName ?? resolved.provider.id,
    model: resolved.model,
    label: resolved.info?.label || resolved.model,
    tier: resolved.info?.tier ?? null,
    source: resolved.source ?? 'strategy',
    reason: resolved.reason,
    typicalCost: resolved.stats?.typicalCost ?? null,
    quality: resolved.stats?.quality ?? null,
    evidence: resolved.stats?.evidence ?? 0,
    proven: resolved.stats?.proven ?? false,
    free: resolved.stats?.free ?? false,
    local: resolved.stats?.local ?? false,
    results: resolved.stats?.results ?? null,
  }
}

export async function routingPlan() {
  const [policy, pinned, list, { profile }] = await Promise.all([getPolicy(), getRouting(), candidates(), observations()])
  const providers = [...new Set(list.map(c => c.provider.id))]

  const tiers = []
  for (const tier of TIERS) {
    const chosen = await resolveModel(tier).catch(() => null)
    tiers.push({
      tier,
      pinned: pinned[tier] ?? '',
      chosen: chosen ? view(chosen) : null,
      alternatives: (chosen?.alternatives ?? []).map(view),
      // Modèles possibles pour épingler ce niveau, dans l'ordre de la stratégie.
      options: rank(list, tier, policy.strategy, policy.useResults).map(c => ({ ref: c.ref, label: c.info.label || c.model, providerName: c.providerName, tier: c.tier, typicalCost: c.stats.typicalCost })),
    })
  }

  const hints: Hint[] = []
  if (!providers.length) hints.push({ id: 'noProvider' })
  else {
    if (policy.fallback && providers.length === 1) hints.push({ id: 'singleProvider' })
    if (policy.strategy !== 'quality') {
      const unpriced = [...new Set(list.filter(c => c.stats.typicalCost === null).map(c => c.info.label || c.model))]
      if (unpriced.length) hints.push({ id: 'missingPrices', params: { models: unpriced.slice(0, 4).join(', '), n: unpriced.length } })
    }
    const pinnedTiers = TIERS.filter(tier => pinned[tier])
    if (pinnedTiers.length) hints.push({ id: 'pinned', params: { tiers: pinnedTiers } })
    if (policy.strategy !== 'quality' && tiers.some(t => t.chosen?.source === 'strategy' && !t.chosen.proven && !t.chosen.free)) hints.push({ id: 'rateToRefine' })
    if (policy.strategy === 'economy') hints.push({ id: 'economyQuality' })
    if (policy.escalation) hints.push({ id: 'escalationCost', params: { below: policy.escalateBelow } })
    // Résultats réels : niveaux pour lesquels ils ont changé le modèle retenu.
    if (policy.useResults) {
      for (const row of tiers) {
        if (row.chosen?.source !== 'strategy') continue
        const without = rank(list, row.tier, policy.strategy, false)[0]
        if (without && without.ref !== row.chosen.ref) hints.push({ id: 'resultsChanged', params: { tiers: [row.tier], model: row.chosen.label, other: without.info.label || without.model } })
      }
    }
    else if (list.some(c => c.stats.results && (c.stats.results.verdict === 'better' || c.stats.results.verdict === 'worse'))) {
      hints.push({ id: 'resultsIgnored' })
    }
  }

  return { policy, profile, providers: providers.length, tiers, hints }
}

/** Pour le comparatif : niveaux pour lesquels chaque modèle est retenu ou sert de repli. */
export async function routingUsage(): Promise<Record<string, { chosenFor: Tier[], fallbackFor: Tier[] }>> {
  const usage: Record<string, { chosenFor: Tier[], fallbackFor: Tier[] }> = {}
  const entry = (ref: string) => (usage[ref] ??= { chosenFor: [], fallbackFor: [] })
  for (const tier of TIERS) {
    const chosen = await resolveModel(tier).catch(() => null)
    if (!chosen || chosen.source === 'simulation') continue
    entry(chosen.ref!).chosenFor.push(tier)
    for (const alternative of chosen.alternatives ?? []) entry(alternative.ref!).fallbackFor.push(tier)
  }
  return usage
}
