import { budgetView, formatDollars, unpricedModels } from './budget'
import { db } from './db'
import { emit } from './bus'
import { asSystem } from './person'
import { resolveEmbedding } from './embeddings'
import { TIERS, hasRealProvider, rank, resolveModel, type Tier } from './gateway'
import { candidates } from './gateway/router'
import { t, tl, uiLocale } from './i18n'
import { completeness } from './memory'
import { channelStats, ctrOf, outcomeStatsByAgent, type Metrics } from './outcomes'
import { pipelineSignals, pipelineStats, stageOf } from './pipeline'
import { PERIODS, scoreboardSignals, type MeasureKey } from './indicators'
import { collectSources } from './collect'
import { runAgent } from './runtime'
import { maintenance } from './transfer'
import { searchAvailable } from './web'

// Business Advisor : le mode proactif de l'orchestrateur.
// La détection est déterministe (aucun LLM, aucun coût) : chaque conseil est
// dédoublonné par empreinte, priorisé, justifié (« pourquoi ») et se referme
// seul quand sa cause disparaît. Pas de fabrique à notifications.
// Les conseils sont rédigés dans la langue de l'interface et régénérés quand elle change.

interface Finding {
  fingerprint: string
  kind: 'gap' | 'opportunity' | 'risk' | 'improvement' | 'cost' | 'system'
  priority: 1 | 2 | 3
  title: string
  detail: string
  why: string
  action?: Record<string, any>
}

const DAY = 86_400_000

/** Titre, détail et justification d'un conseil à partir de ses clés de traduction. */
function texts(key: string, params: { title?: Record<string, unknown>, detail?: Record<string, unknown>, why?: Record<string, unknown> } = {}) {
  return {
    title: t(`advisor.${key}.title`, params.title),
    detail: t(`advisor.${key}.detail`, params.detail),
    why: t(`advisor.${key}.why`, params.why),
  }
}

async function detect(businessId: string): Promise<Finding[]> {
  const findings: Finding[] = []
  const business = await db().business.findUniqueOrThrow({ where: { id: businessId } })
  const now = Date.now()

  // ── Contexte incomplet ──
  const state = await completeness(businessId)
  for (const check of state.checks.filter(c => !c.ok)) {
    findings.push({
      fingerprint: `gap:${check.id}`,
      kind: 'gap',
      priority: check.weight >= 3 ? 1 : check.weight === 2 ? 2 : 3,
      title: t('advisor.gapTitle', { label: check.label }),
      detail: check.question,
      why: check.why,
      action: { type: 'ask', topic: check.section, question: check.question },
    })
  }

  // ── Système ──
  if (!(await hasRealProvider())) {
    findings.push({
      fingerprint: 'system:no-provider',
      kind: 'system',
      priority: 1,
      ...texts('noProvider'),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }
  const agents = await db().agent.findMany({ where: { businessId, enabled: true } })
  const searchers = agents.filter(a => (a.tools as unknown as string[]).includes('web_search'))
  if (searchers.length && !(await searchAvailable())) {
    const anthropic = await db().provider.findUnique({ where: { id: 'anthropic' } })
    if (!anthropic?.enabled) {
      findings.push({
        fingerprint: 'system:no-web-search',
        kind: 'system',
        priority: 2,
        ...texts('noWebSearch', { detail: { agents: searchers.map(a => a.name).join(', ') }, why: { n: searchers.length } }),
        action: { type: 'open', to: '/connectors' },
      })
    }
  }

  // Recherche dans la mémoire limitée aux mots-clés alors qu'un vrai modèle est configuré.
  if (await hasRealProvider()) {
    const embedding = await resolveEmbedding()
    if (!embedding.semantic) {
      findings.push({
        fingerprint: 'system:no-semantic-search',
        kind: 'system',
        priority: 3,
        ...texts(embedding.fallback ? 'semanticUnavailable' : 'noSemanticSearch'),
        action: { type: 'open', to: '/settings?tab=models' },
      })
    }
  }

  // ── Résultats réels des actions (boucle de retour fondée sur des faits) ──
  const due = await db().outcome.count({ where: { businessId, status: 'pending', dueAt: { lte: new Date(now) } } })
  if (due) {
    findings.push({
      fingerprint: 'outcome:due',
      kind: 'improvement',
      priority: 2,
      ...texts('outcomesDue', { title: { n: due } }),
      action: { type: 'open', to: '/approvals?tab=results' },
    })
  }
  const byAgent = await outcomeStatsByAgent(businessId)
  for (const agent of agents) {
    const emails = byAgent[agent.slug]?.emails
    // Seuil de 8 emails : en dessous, l'écart peut tenir au hasard.
    if (emails && emails.measured >= 8 && emails.replyRate! < 0.05) {
      findings.push({
        fingerprint: `improvement:reply-rate:${agent.slug}`,
        kind: 'improvement',
        priority: 2,
        ...texts('replyRate', { title: { name: agent.name }, detail: { rate: Math.round(emails.replyRate! * 100), n: emails.measured }, why: { replies: emails.replies, n: emails.measured } }),
        action: { type: 'improve_agent', slug: agent.slug },
      })
    }
  }
  const channels = (await channelStats(businessId)).filter(c => c.measured >= 3).sort((a, b) => b.avgInteractions - a.avgInteractions)
  if (channels.length >= 2) {
    const [best, worst] = [channels[0]!, channels.at(-1)!]
    const ratio = worst.avgInteractions > 0 ? best.avgInteractions / worst.avgInteractions : Infinity
    // Un canal qui fait moins réagir mais amène plus de contacts n'est pas à délaisser.
    if (best.avgInteractions >= 5 && ratio >= 2 && worst.leadsPerPost <= best.leadsPerPost) {
      findings.push({
        fingerprint: `opportunity:channel:${best.channel}:${worst.channel}`,
        kind: 'opportunity',
        priority: 3,
        ...texts('channelGap', {
          title: { best: best.channel, worst: worst.channel, ratio: Number.isFinite(ratio) ? Math.round(ratio * 10) / 10 : '∞' },
          detail: { best: best.channel, worst: worst.channel },
          why: { best: best.channel, bestAvg: best.avgInteractions.toFixed(1), bestN: best.measured, worst: worst.channel, worstAvg: worst.avgInteractions.toFixed(1), worstN: worst.measured },
        }),
        action: { type: 'open', to: '/approvals?tab=results' },
      })
    }
  }

  // ── Pipeline commercial : relances, prospects qualifiés en attente, conversion ──
  const signals = await pipelineSignals(businessId)
  if (signals.stalled.length) {
    findings.push({
      fingerprint: 'opportunity:follow-up',
      kind: 'opportunity',
      priority: 2,
      ...texts('followUp', { title: { n: signals.stalled.length }, detail: { names: signals.stalled.slice(0, 5).map(e => e.name).join(', ') } }),
      action: { type: 'open', to: '/pipeline' },
    })
  }
  if (signals.waiting.length) {
    findings.push({
      fingerprint: 'opportunity:contact-qualified',
      kind: 'opportunity',
      priority: 2,
      ...texts('contactQualified', { title: { n: signals.waiting.length }, detail: { names: signals.waiting.slice(0, 5).map(e => e.name).join(', '), first: signals.waiting[0]!.name } }),
      action: { type: 'workflow', workflow: 'prospect-qualification', params: { prospect: signals.waiting[0]!.name } },
    })
  }
  const funnel = await pipelineStats(businessId)
  // Seuil de 10 prospects contactés : en dessous, le taux ne dit pas grand-chose.
  if (funnel.reached.contacted >= 10 && funnel.rates.reply !== null && funnel.rates.reply < 0.1) {
    findings.push({
      fingerprint: 'improvement:conversion',
      kind: 'improvement',
      priority: 2,
      ...texts('lowConversion', { detail: { rate: Math.round(funnel.rates.reply * 100), n: funnel.reached.contacted }, why: { replies: funnel.reached.discussion, n: funnel.reached.contacted } }),
      action: { type: 'open', to: '/pipeline' },
    })
  }

  // ── Référencement : pages du site mesurées quatre semaines après publication ──
  // Une action à la fois par page : invisible dans la recherche, presque en première page, ou peu cliquée.
  // Nombres décimaux à la façon de la langue de l'interface (11,4 en français).
  const num = (value: number) => value.toLocaleString(({ fr: 'fr-FR', ar: 'ar-u-nu-latn', en: 'en-US' } as Record<string, string>)[uiLocale()] ?? 'en-US', { maximumFractionDigits: 1 })
  const seoAsk = (key: string, params: Record<string, unknown>) => ({ type: 'chat', to: `/chat?ask=${encodeURIComponent(t(`advisor.${key}.prompt`, params))}` })
  const pages = await db().outcome.findMany({ where: { businessId, kind: 'page', status: 'measured', measuredAt: { gt: new Date(now - 120 * DAY) } }, orderBy: { measuredAt: 'desc' }, take: 20 })
  let seoTips = 0
  for (const page of pages) {
    if (seoTips >= 3) break
    const m = (page.metrics ?? {}) as Metrics
    const ctr = ctrOf(m)
    const title = page.title
    if (m.impressions === 0) {
      findings.push({ fingerprint: `risk:seo-invisible:${page.id}`, kind: 'risk', priority: 2, ...texts('seoInvisible', { title: { title }, detail: { title } }), action: seoAsk('seoInvisible', { title }) })
      seoTips++
    }
    else if (typeof m.position === 'number' && m.position > 7 && m.position <= 20 && (m.impressions ?? 0) >= 50) {
      findings.push({ fingerprint: `opportunity:seo-near:${page.id}`, kind: 'opportunity', priority: 2, ...texts('seoNearFirstPage', { title: { title }, detail: { title, position: num(m.position), impressions: m.impressions } }), action: seoAsk('seoNearFirstPage', { title, position: num(m.position) }) })
      seoTips++
    }
    else if ((m.impressions ?? 0) >= 300 && ctr !== null && ctr < 0.015) {
      const rate = num(ctr * 100)
      findings.push({ fingerprint: `improvement:seo-ctr:${page.id}`, kind: 'improvement', priority: 2, ...texts('seoLowCtr', { title: { title }, detail: { title, ctr: rate, impressions: m.impressions, clicks: m.clicks ?? 0 } }), action: seoAsk('seoLowCtr', { title, ctr: rate, impressions: m.impressions }) })
      seoTips++
    }
  }

  // ── Lecture automatique : des résultats saisis à la main alors qu'un connecteur pourrait les lire ──
  const [manualResults, dueResults] = await Promise.all([
    db().outcome.count({ where: { businessId, status: 'measured', source: { in: ['manual', ''] } } }),
    db().outcome.count({ where: { businessId, status: 'pending', dueAt: { lte: new Date() } } }),
  ])
  if ((manualResults >= 5 || dueResults >= 3) && !(await collectSources()).length) {
    findings.push({
      fingerprint: 'opportunity:auto-results',
      kind: 'opportunity',
      priority: 3,
      ...texts('autoResults', { detail: { manual: manualResults, due: dueResults } }),
      action: { type: 'open', to: '/connectors' },
    })
  }

  // ── Objectifs et indicateurs : retard sur le rythme, objectifs non mesurés, valeurs à saisir ──
  const scores = await scoreboardSignals(businessId)
  // L'action proposée dépend de ce qui fait avancer la mesure.
  const remedy = (measure: MeasureKey | null) => {
    if (measure === 'customers_won' || measure === 'prospects_found' || measure === 'prospects_qualified') return { type: 'workflow', workflow: 'client-acquisition', params: {} }
    if (measure === 'posts_published' || measure === 'post_engagement') return { type: 'workflow', workflow: 'content-week', params: {} }
    if (measure === 'meetings' || measure === 'reply_rate' || measure === 'prospects_contacted' || measure === 'emails_sent' || measure === 'close_rate' || measure === 'pipeline_active') return { type: 'open', to: '/pipeline' }
    return { type: 'open', to: '/' }
  }
  for (const goal of scores.behind.slice(0, 3)) {
    findings.push({
      fingerprint: `risk:goal-behind:${goal.id}`,
      kind: 'risk',
      priority: 1,
      ...(goal.link.period
        ? texts('goalPace', { title: { name: goal.name }, detail: { current: Math.round(goal.current ?? 0), target: goal.link.targetValue, days: PERIODS[goal.link.period] } })
        : texts('goalBehind', {
            title: { name: goal.name },
            detail: { current: Math.round(goal.current ?? 0), target: goal.link.targetValue, progress: Math.round((goal.progress ?? 0) * 100), elapsed: Math.round((goal.expected ?? 0) * 100) },
            why: { due: goal.link.dueDate?.slice(0, 10) ?? '' },
          })),
      action: remedy(goal.link.measure),
    })
  }
  if (scores.unmeasured.length) {
    findings.push({
      fingerprint: 'gap:goals-unmeasured',
      kind: 'gap',
      priority: 3,
      ...texts('goalsUnmeasured', { title: { n: scores.unmeasured.length }, detail: { names: scores.unmeasured.slice(0, 5).map(g => g.name).join(', ') } }),
      action: { type: 'open', to: '/?goals=1' },
    })
  }
  if (scores.stale.length) {
    findings.push({
      fingerprint: 'gap:indicators-stale',
      kind: 'gap',
      priority: 3,
      ...texts('indicatorsStale', { title: { n: scores.stale.length }, detail: { names: scores.stale.slice(0, 5).map(i => i.name).join(', ') } }),
      action: { type: 'open', to: '/' },
    })
  }

  // ── Choix des modèles : économies possibles, fournisseurs instables, escalades ──
  const models = await candidates()
  const label = (ref: string) => {
    const hit = models.find(c => c.ref === ref)
    return hit ? `${hit.info.label || hit.model} (${hit.providerName})` : ref
  }
  const chosenByTier: [Tier, Awaited<ReturnType<typeof resolveModel>>][] = []
  for (const tier of TIERS) {
    const chosen = await resolveModel(tier).catch(() => null)
    if (chosen) chosenByTier.push([tier, chosen])
    const current = chosen?.stats
    if (!chosen || !current?.proven || current.typicalCost == null || current.typicalCost === 0) continue
    // Un modèle éprouvé, de qualité comparable, nettement moins cher pour le même niveau.
    const cheaper = rank(models, tier, 'balanced').find(c => c.tier === tier && c.ref !== chosen.ref && c.stats.proven && c.stats.results?.verdict !== 'worse'
      && c.stats.quality >= current.quality - 0.3 && c.stats.typicalCost != null && c.stats.typicalCost <= current.typicalCost! * 0.7)
    if (cheaper) {
      const ratio = Math.round((current.typicalCost / Math.max(cheaper.stats.typicalCost!, 1e-9)) * 10) / 10
      findings.push({
        fingerprint: `cost:savings:${tier}:${cheaper.ref}`,
        kind: 'cost',
        priority: 2,
        ...texts('routingSavings', {
          title: { tier: t(`tiers.${tier}`) },
          detail: { cheap: label(cheaper.ref), current: label(chosen.ref!), q1: cheaper.stats.quality.toFixed(1), q2: current.quality.toFixed(1), ratio },
          why: { n1: cheaper.stats.evidence, n2: current.evidence, c1: `$${cheaper.stats.typicalCost!.toPrecision(2)}`, c2: `$${current.typicalCost.toPrecision(2)}` },
        }),
        action: { type: 'open', to: '/settings?tab=models' },
      })
    }
  }
  // Résultats réels : un modèle nettement meilleur que rien n'utilise, un modèle épinglé nettement moins bon.
  const gap = (lift: number) => `${lift >= 1 ? '+' : '−'}${Math.round(Math.abs(lift - 1) * 100)}`
  const routedRefs = new Set(chosenByTier.map(([, chosen]) => chosen.ref))
  const better = models
    .filter(c => c.stats.results?.verdict === 'better' && !routedRefs.has(c.ref))
    .sort((a, b) => b.stats.results!.lift - a.stats.results!.lift)[0]
  if (better) {
    const r = better.stats.results!
    findings.push({
      fingerprint: `opportunity:results-better:${better.ref}`,
      kind: 'opportunity',
      priority: 2,
      ...texts('resultsBetter', { title: { model: label(better.ref) }, detail: { model: label(better.ref), gap: gap(r.lift), n: r.n, tier: t(`tiers.${better.tier}`) }, why: { n: r.n } }),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }
  for (const [tier, chosen] of chosenByTier) {
    const r = chosen.stats?.results
    if (chosen.source !== 'manual' || r?.verdict !== 'worse') continue
    findings.push({
      fingerprint: `risk:results-worse:${chosen.ref}`,
      kind: 'risk',
      priority: 2,
      ...texts('resultsWorse', { title: { model: label(chosen.ref!) }, detail: { model: label(chosen.ref!), gap: gap(r.lift), n: r.n, tier: t(`tiers.${tier}`) }, why: { n: r.n } }),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }

  const recent = await db().run.findMany({
    where: { businessId, startedAt: { gt: new Date(now - 30 * DAY) } },
    select: { routing: true, startedAt: true },
  })
  const weekRouting = recent.filter(r => r.startedAt.getTime() > now - 7 * DAY).map(r => (r.routing ?? {}) as Record<string, any>)
  const failures = new Map<string, number>()
  for (const routing of weekRouting) for (const fallback of routing.fallbacks ?? []) {
    const provider = String(fallback.from).split(':')[0]!
    failures.set(provider, (failures.get(provider) ?? 0) + 1)
  }
  for (const [provider, count] of failures) {
    if (count < 3) continue
    const name = models.find(c => c.provider.id === provider)?.providerName ?? provider
    findings.push({
      fingerprint: `risk:unstable:${provider}`,
      kind: 'risk',
      priority: 2,
      ...texts('unstableProvider', { title: { name, n: count }, detail: { name }, why: { n: count } }),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }
  const providerErrors = weekRouting.filter(r => r.providerError).length
  if (providerErrors >= 2 && new Set(models.map(c => c.provider.id)).size <= 1) {
    findings.push({
      fingerprint: 'risk:single-provider',
      kind: 'risk',
      priority: 2,
      ...texts('singleProvider', { why: { n: providerErrors } }),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }
  const escalations = new Map<string, number>()
  for (const run of recent) {
    const from = ((run.routing ?? {}) as Record<string, any>).escalatedFrom?.model
    if (from) escalations.set(from, (escalations.get(from) ?? 0) + 1)
  }
  for (const [ref, count] of escalations) {
    if (count < 3) continue
    findings.push({
      fingerprint: `improvement:escalations:${ref}`,
      kind: 'improvement',
      priority: 2,
      ...texts('frequentEscalations', { title: { model: label(ref) }, detail: { model: label(ref), n: count }, why: { n: count } }),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }

  // ── Coûts invisibles : modèles utilisés sans tarif ──
  const unpriced = await unpricedModels(businessId, new Date(now - 30 * DAY))
  if (unpriced.length) {
    findings.push({
      fingerprint: `cost:missing-prices:${unpriced.join(',').slice(0, 80)}`,
      kind: 'cost',
      priority: 2,
      ...texts('missingPrices', { title: { n: unpriced.length }, detail: { models: unpriced.map(k => k.split(':').slice(1).join(':')).join(', ') } }),
      action: { type: 'open', to: '/settings?tab=models' },
    })
  }

  // ── Budget du mois ──
  const budget = await budgetView(businessId)
  if (budget.state === 'alert' || budget.state === 'reached') {
    const figures = { spent: formatDollars(budget.spent), limit: formatDollars(budget.limit!), percent: Math.round(budget.ratio! * 100) }
    findings.push({
      fingerprint: `cost:budget-${budget.state}:${budget.from.toISOString().slice(0, 7)}`,
      kind: 'cost',
      priority: budget.state === 'reached' ? 1 : 2,
      ...texts(budget.state === 'alert' ? 'budgetAlert' : budget.stop ? 'budgetReached' : 'budgetExceeded', { title: figures, detail: figures, why: figures }),
      action: { type: 'open', to: '/journal?tab=costs' },
    })
  }

  // ── Gouvernance : validations qui stagnent ──
  const stale = await db().approval.count({ where: { businessId, status: 'pending', createdAt: { lt: new Date(now - 3 * DAY) } } })
  if (stale) {
    findings.push({
      fingerprint: 'risk:stale-approvals',
      kind: 'risk',
      priority: 2,
      ...texts('staleApprovals', { title: { n: stale }, why: { n: stale } }),
      action: { type: 'open', to: '/approvals' },
    })
  }
  const toPublish = await db().approval.count({ where: { businessId, status: 'approved', type: { in: ['publication', 'email'] } } })
  if (toPublish) {
    findings.push({
      fingerprint: 'risk:approved-not-published',
      kind: 'risk',
      priority: 3,
      ...texts('toPublish', { title: { n: toPublish } }),
      action: { type: 'open', to: '/approvals' },
    })
  }

  // ── Missions en échec ──
  const failed = await db().mission.findMany({ where: { businessId, status: 'failed' }, take: 3, orderBy: { createdAt: 'desc' } })
  for (const mission of failed) {
    findings.push({
      fingerprint: `risk:mission-failed:${mission.id}`,
      kind: 'risk',
      priority: 2,
      ...texts('missionFailed', { title: { title: mission.title } }),
      action: { type: 'open', to: '/activity?tab=errors' },
    })
  }

  // ── Performance des agents (boucle de retour) ──
  const runs = await db().run.findMany({ where: { businessId, startedAt: { gt: new Date(now - 30 * DAY) } } })
  for (const agent of agents) {
    const own = runs.filter(r => r.agentSlug === agent.slug)
    const scores = own.flatMap(r => [r.rating, r.autoScore].filter((v): v is number => v != null))
    if (scores.length >= 3) {
      const average = (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)
      if (Number(average) < 3.2) {
        findings.push({
          fingerprint: `improvement:agent-quality:${agent.slug}`,
          kind: 'improvement',
          priority: 2,
          ...texts('agentQuality', { title: { name: agent.name }, detail: { average }, why: { n: scores.length, average } }),
          action: { type: 'improve_agent', slug: agent.slug },
        })
      }
    }
    const failures = own.filter(r => r.status === 'failed').length
    if (own.length >= 4 && failures / own.length > 0.4) {
      findings.push({
        fingerprint: `risk:agent-failures:${agent.slug}`,
        kind: 'risk',
        priority: 2,
        ...texts('agentFailures', { title: { name: agent.name }, detail: { failed: failures, total: own.length }, why: { rate: Math.round((failures / own.length) * 100) } }),
        action: { type: 'open', to: `/agents/${agent.slug}` },
      })
    }
  }

  // ── Coûts ──
  const week = runs.filter(r => r.startedAt.getTime() > now - 7 * DAY)
  const total = week.reduce((sum, r) => sum + r.cost, 0)
  if (total > 2) {
    const byAgent = new Map<string, number>()
    for (const run of week) byAgent.set(run.agentSlug, (byAgent.get(run.agentSlug) ?? 0) + run.cost)
    const [top, cost] = [...byAgent.entries()].sort((a, b) => b[1] - a[1])[0]!
    const agent = agents.find(a => a.slug === top)
    if (agent && cost / total > 0.5 && agent.modelTier === 'reasoning' && agent.slug !== 'orchestrator') {
      findings.push({
        fingerprint: `cost:agent:${top}`,
        kind: 'cost',
        priority: 3,
        ...texts('cost', { title: { name: agent.name, share: Math.round((cost / total) * 100) }, detail: { cost: cost.toFixed(2) }, why: { total: total.toFixed(2) } }),
        action: { type: 'open', to: `/agents/${agent.slug}` },
      })
    }
  }

  // ── Opportunités ──
  const prospects = await db().entity.findMany({ where: { businessId, type: 'prospect' } })
  // Prospects pas encore contactés et sans score : un prospect noté est déjà qualifié
  // (conseil « jamais contactés » plus bas), un prospect contacté n'est plus à étudier.
  const unqualified = prospects.filter((p) => {
    const data = (p.data ?? {}) as Record<string, any>
    return stageOf(p) === 'new' && p.status !== 'archived' && !data.qualification && !data.qualified && typeof data.score !== 'number'
  })
  if (unqualified.length) {
    const names = `${unqualified.slice(0, 5).map(p => p.name).join(', ')}${unqualified.length > 5 ? '…' : ''}`
    findings.push({
      fingerprint: 'opportunity:prospects-to-qualify',
      kind: 'opportunity',
      priority: 2,
      ...texts('prospects', { title: { n: unqualified.length }, detail: { names } }),
      action: { type: 'workflow', workflow: 'prospect-qualification', params: { prospect: unqualified[0]!.name } },
    })
  }
  const competitors = await db().entity.findMany({ where: { businessId, type: 'competitor', createdAt: { gt: new Date(now - 7 * DAY) }, origin: { startsWith: 'agent:' } } })
  if (competitors.length) {
    findings.push({
      fingerprint: `opportunity:new-competitors:${competitors.map(c => c.id).sort().join('-').slice(0, 60)}`,
      kind: 'opportunity',
      priority: 3,
      ...texts('competitors', { title: { names: competitors.map(c => c.name).join(', ') } }),
      action: { type: 'workflow', workflow: 'competitor-watch', params: {} },
    })
  }

  // ── Automatisation possible ──
  const missions = await db().mission.findMany({ where: { businessId, status: 'done', workflow: { not: '' }, createdAt: { gt: new Date(now - 30 * DAY) } } })
  const repeated = new Map<string, number>()
  for (const mission of missions) repeated.set(mission.workflow, (repeated.get(mission.workflow) ?? 0) + 1)
  for (const [workflow, count] of repeated) {
    if (count >= 3 && workflow !== 'weekly-report') {
      findings.push({
        fingerprint: `improvement:automate:${workflow}`,
        kind: 'improvement',
        priority: 3,
        ...texts('automate', { title: { workflow }, detail: { n: count }, why: { n: count } }),
        action: { type: 'open', to: '/automation' },
      })
    }
  }

  if (business.status !== 'active') {
    findings.push({
      fingerprint: 'system:onboarding',
      kind: 'system',
      priority: 1,
      ...texts('onboarding', { why: { status: t(`advisor.steps.${business.status}`) } }),
      action: { type: 'open', to: '/onboarding' },
    })
  }
  return findings
}

interface ScanResult { created: number, resolved: number }

// Une seule analyse à la fois par business : deux passages simultanés créeraient deux fois le même conseil.
const running = new Map<string, Promise<ScanResult>>()
const waiting = new Map<string, Promise<ScanResult>>()

/**
 * Analyse le business. Une demande reçue pendant un passage attend le suivant, qui tient
 * compte de ce qui vient de changer ; les demandes en attente partagent ce même passage.
 */
export function scan(businessId: string): Promise<ScanResult> {
  const queued = waiting.get(businessId)
  if (queued) return queued
  const current = running.get(businessId)
  if (!current) return start(businessId)
  const next = current.catch(() => null).then(() => {
    waiting.delete(businessId)
    return start(businessId)
  })
  waiting.set(businessId, next)
  return next
}

function start(businessId: string): Promise<ScanResult> {
  // Lus par toute l'équipe : rédigés dans la langue du workspace, quel que soit le déclencheur.
  const pass = asSystem(() => analyse(businessId)).finally(() => running.delete(businessId))
  running.set(businessId, pass)
  return pass
}

async function analyse(businessId: string): Promise<ScanResult> {
  const findings = await detect(businessId)
  const existing = await db().insight.findMany({ where: { businessId, origin: 'advisor' } })
  let created = 0
  let resolved = 0
  let rewritten = 0

  for (const finding of findings) {
    const current = existing.find(e => e.fingerprint === finding.fingerprint)
    const data = { kind: finding.kind, priority: finding.priority, title: finding.title, detail: finding.detail, why: finding.why, action: (finding.action ?? {}) as never }
    if (!current) {
      await db().insight.create({ data: { businessId, fingerprint: finding.fingerprint, origin: 'advisor', ...data } })
      created++
    }
    else if (current.status === 'done') {
      // La cause est revenue : le conseil redevient actif.
      await db().insight.update({ where: { id: current.id }, data: { ...data, status: 'new' } })
      created++
    }
    else {
      if (current.title !== data.title || current.detail !== data.detail || current.why !== data.why) rewritten++
      await db().insight.update({ where: { id: current.id }, data })
    }
  }

  // La cause a disparu : le conseil se referme de lui-même.
  const active = new Set(findings.map(f => f.fingerprint))
  for (const insight of existing) {
    if (!active.has(insight.fingerprint) && (insight.status === 'new' || insight.status === 'accepted')) {
      await db().insight.update({ where: { id: insight.id }, data: { status: 'done' } })
      resolved++
    }
  }
  // Un changement de langue réécrit les textes sans rien créer : l'interface doit aussi se rafraîchir.
  if (created || resolved || rewritten) await emit('insights.updated', { created, resolved }, { businessId })
  return { created, resolved }
}

// Analyses regroupées : plusieurs événements rapprochés ne déclenchent qu'un passage.
const timers = new Map<string, NodeJS.Timeout>()
export function scheduleScan(businessId: string, delay = 1500): void {
  clearTimeout(timers.get(businessId))
  timers.set(businessId, setTimeout(() => {
    timers.delete(businessId)
    if (maintenance()) return scheduleScan(businessId, 5000)
    scan(businessId).catch(error => console.error('[advisor] scan failed', error))
  }, delay))
}

/** Revue stratégique par le modèle, à la demande : opportunités, incohérences, améliorations de l'outil. */
export async function strategicReview(businessId: string) {
  const [business, approvals, missions, decisions] = await Promise.all([
    db().business.findUniqueOrThrow({ where: { id: businessId }, select: { language: true } }),
    db().approval.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 10 }),
    db().mission.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 8 }),
    db().decision.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 8 }),
  ])
  return runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'advisor.review',
    title: tl(business.language, 'advisor.reviewTitle'),
    effort: 'high',
    task: [
      'Carry out a strategic review of the business from its memory and recent activity. Flag at most 5 genuinely useful points with insight_suggest, each backed by observed facts:',
      '- a commercial opportunity or under-served segment;',
      '- an inconsistency between the positioning and recent content;',
      '- a risk or blind spot;',
      '- an improvement to the tool itself: a missing agent, a skill to create, a task that could be automated, a process that costs too many model calls.',
      'Do not repeat missing information already flagged elsewhere. If nothing important stands out, simply say so.',
      `\n## Recent activity\nMissions: ${missions.map(m => `${m.title} (${m.status})`).join('; ') || 'none'}\nSubmitted content and actions: ${approvals.map(a => `${a.title} [${a.status}]`).join('; ') || 'none'}\nDecisions: ${decisions.map(d => d.title).join('; ') || 'none'}`,
      approvals.filter(a => a.type === 'publication').slice(0, 3).map(a => `\n### Recent content — ${a.title}\n${String((a.payload as Record<string, any>).content ?? '').slice(0, 1200)}`).join('\n'),
    ].join('\n'),
    onlyTools: ['insight_suggest', 'memory_search', 'memory_read'],
  })
}
