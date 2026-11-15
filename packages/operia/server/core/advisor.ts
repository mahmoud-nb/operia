import { db } from './db'
import { emit } from './bus'
import { hasRealProvider } from './gateway'
import { completeness } from './memory'
import { runAgent } from './runtime'
import { searchAvailable } from './web'

// Business Advisor : le mode proactif de l'orchestrateur.
// La détection est déterministe (aucun LLM, aucun coût) : chaque conseil est
// dédoublonné par empreinte, priorisé, justifié (« pourquoi ») et se referme
// seul quand sa cause disparaît. Pas de fabrique à notifications.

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
      title: `Information manquante : ${check.label}`,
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
      title: 'Aucun modèle IA configuré',
      detail: "Operia fonctionne en mode simulation : le circuit est complet, mais les livrables sont des gabarits. Ajoutez une clé API (Claude, OpenAI, Gemini, Mistral…) ou un modèle local Ollama.",
      why: 'Seul le fournisseur « Simulation » est actif.',
      action: { type: 'open', to: '/settings' },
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
        title: 'Recherche web indisponible pour les agents',
        detail: `${searchers.map(a => a.name).join(', ')} ont besoin de chercher sur le web (prospects, concurrents). Activez Claude (recherche web native) ou un connecteur Tavily / Brave Search.`,
        why: `${searchers.length} agent(s) disposent de l'outil de recherche sans moyen de l'utiliser.`,
        action: { type: 'open', to: '/connectors' },
      })
    }
  }

  // ── Gouvernance : validations qui stagnent ──
  const stale = await db().approval.count({ where: { businessId, status: 'pending', createdAt: { lt: new Date(now - 3 * DAY) } } })
  if (stale) {
    findings.push({
      fingerprint: 'risk:stale-approvals',
      kind: 'risk',
      priority: 2,
      title: `${stale} validation(s) en attente depuis plus de 3 jours`,
      detail: 'Des contenus ou actions préparés par les agents attendent votre décision. Un contenu qui tarde perd de sa pertinence.',
      why: `${stale} élément(s) créés il y a plus de 3 jours sont encore « en attente ».`,
      action: { type: 'open', to: '/approvals' },
    })
  }
  const toPublish = await db().approval.count({ where: { businessId, status: 'approved', type: { in: ['publication', 'email'] } } })
  if (toPublish) {
    findings.push({
      fingerprint: 'risk:approved-not-published',
      kind: 'risk',
      priority: 3,
      title: `${toPublish} contenu(s) validé(s) à publier`,
      detail: 'Ces contenus sont validés mais pas encore marqués comme publiés. Publiez-les, puis indiquez-le pour que le résultat soit enregistré.',
      why: 'Sans connecteur de publication, la mise en ligne reste manuelle.',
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
      title: `Mission interrompue : ${mission.title}`,
      detail: "Une étape a échoué. Consultez l'erreur dans le centre d'activité, puis relancez ou annulez la mission.",
      why: 'La mission est à l’état « échec ».',
      action: { type: 'open', to: '/activity' },
    })
  }

  // ── Performance des agents (boucle de retour) ──
  const runs = await db().run.findMany({ where: { businessId, startedAt: { gt: new Date(now - 30 * DAY) } } })
  for (const agent of agents) {
    const own = runs.filter(r => r.agentSlug === agent.slug)
    const scores = own.flatMap(r => [r.rating, r.autoScore].filter((v): v is number => v != null))
    if (scores.length >= 3) {
      const average = scores.reduce((a, b) => a + b, 0) / scores.length
      if (average < 3.2) {
        findings.push({
          fingerprint: `improvement:agent-quality:${agent.slug}`,
          kind: 'improvement',
          priority: 2,
          title: `L'agent ${agent.name} obtient des résultats moyens`,
          detail: `Note moyenne ${average.toFixed(1)}/5. L'orchestrateur peut proposer une révision de ses instructions à partir des retours ; vous validez avant application, avec retour arrière possible.`,
          why: `${scores.length} évaluation(s) sur 30 jours, moyenne ${average.toFixed(1)}/5.`,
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
        title: `L'agent ${agent.name} échoue souvent`,
        detail: `${failures} exécution(s) sur ${own.length} ont échoué. Vérifiez son modèle et ses outils dans l'Agent Studio.`,
        why: `Taux d'échec de ${Math.round((failures / own.length) * 100)} % sur 30 jours.`,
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
        title: `${agent.name} concentre ${Math.round((cost / total) * 100)} % des coûts`,
        detail: `${cost.toFixed(2)} $ sur 7 jours avec un modèle de niveau « Raisonnement ». Un modèle « Équilibré » suffit souvent pour ce rôle : testez-le et comparez les notes.`,
        why: `Coût total sur 7 jours : ${total.toFixed(2)} $.`,
        action: { type: 'open', to: `/agents/${agent.slug}` },
      })
    }
  }

  // ── Opportunités ──
  const prospects = await db().entity.findMany({ where: { businessId, type: 'prospect' } })
  const unqualified = prospects.filter(p => !(p.data as Record<string, any>)?.qualification && !(p.data as Record<string, any>)?.qualified)
  if (unqualified.length) {
    findings.push({
      fingerprint: 'opportunity:prospects-to-qualify',
      kind: 'opportunity',
      priority: 2,
      title: `${unqualified.length} prospect(s) à qualifier`,
      detail: `Prospects identifiés mais pas encore étudiés : ${unqualified.slice(0, 5).map(p => p.name).join(', ')}${unqualified.length > 5 ? '…' : ''}. Lancez une étude ciblée pour vérifier leur adéquation à votre offre.`,
      why: 'Ces prospects n’ont pas de fiche de qualification dans la mémoire.',
      action: { type: 'workflow', workflow: 'prospect-qualification', params: { prospect: unqualified[0]!.name } },
    })
  }
  const competitors = await db().entity.findMany({ where: { businessId, type: 'competitor', createdAt: { gt: new Date(now - 7 * DAY) }, origin: { startsWith: 'agent:' } } })
  if (competitors.length) {
    findings.push({
      fingerprint: `opportunity:new-competitors:${competitors.map(c => c.id).sort().join('-').slice(0, 60)}`,
      kind: 'opportunity',
      priority: 3,
      title: `Nouveau(x) concurrent(s) identifié(s) : ${competitors.map(c => c.name).join(', ')}`,
      detail: 'Un agent a repéré un concurrent absent de votre mémoire. Une analyse comparative permettrait de préciser votre différenciation.',
      why: 'Entité « concurrent » créée par un agent ces 7 derniers jours.',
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
        title: `Tâche récurrente à automatiser : ${workflow}`,
        detail: `Vous avez lancé ce workflow ${count} fois en 30 jours. Un hook planifié peut le préparer automatiquement chaque semaine ; les validations restent entre vos mains.`,
        why: `${count} exécutions manuelles du même workflow sur 30 jours.`,
        action: { type: 'open', to: '/automation' },
      })
    }
  }

  if (business.status !== 'active') {
    findings.push({
      fingerprint: 'system:onboarding',
      kind: 'system',
      priority: 1,
      title: "L'initialisation du business n'est pas terminée",
      detail: 'Terminez le parcours pour que les agents disposent des objectifs et du roadmap.',
      why: `Étape actuelle : ${business.status}.`,
      action: { type: 'open', to: '/onboarding' },
    })
  }
  return findings
}

export async function scan(businessId: string): Promise<{ created: number, resolved: number }> {
  const findings = await detect(businessId)
  const existing = await db().insight.findMany({ where: { businessId, origin: 'advisor' } })
  let created = 0
  let resolved = 0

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
  if (created || resolved) await emit('insights.updated', { created, resolved }, { businessId })
  return { created, resolved }
}

// Analyses regroupées : plusieurs événements rapprochés ne déclenchent qu'un passage.
const timers = new Map<string, NodeJS.Timeout>()
export function scheduleScan(businessId: string, delay = 1500): void {
  clearTimeout(timers.get(businessId))
  timers.set(businessId, setTimeout(() => {
    timers.delete(businessId)
    scan(businessId).catch(error => console.error('[advisor] analyse en échec', error))
  }, delay))
}

/** Revue stratégique par le modèle, à la demande : opportunités, incohérences, améliorations de l'outil. */
export async function strategicReview(businessId: string) {
  const [approvals, missions, decisions] = await Promise.all([
    db().approval.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 10 }),
    db().mission.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 8 }),
    db().decision.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 8 }),
  ])
  return runAgent({
    businessId,
    agentSlug: 'orchestrator',
    purpose: 'advisor.review',
    title: 'Revue stratégique',
    effort: 'high',
    task: [
      "Fais une revue stratégique du business à partir de sa mémoire et de l'activité récente. Signale au plus 5 points réellement utiles avec insight_suggest, chacun justifié par des faits observés :",
      '- opportunité commerciale ou segment sous-exploité ;',
      '- incohérence entre le positionnement et les contenus récents ;',
      "- risque ou angle mort ;",
      "- amélioration de l'outil lui-même : agent manquant, skill à créer, tâche automatisable, processus trop coûteux en appels au modèle.",
      "Ne répète pas les informations manquantes déjà signalées par ailleurs. Si rien d'important ne ressort, dis-le simplement.",
      `\n## Activité récente\nMissions : ${missions.map(m => `${m.title} (${m.status})`).join(' ; ') || 'aucune'}\nContenus et actions soumis : ${approvals.map(a => `${a.title} [${a.status}]`).join(' ; ') || 'aucun'}\nDécisions : ${decisions.map(d => d.title).join(' ; ') || 'aucune'}`,
      approvals.filter(a => a.type === 'publication').slice(0, 3).map(a => `\n### Contenu récent — ${a.title}\n${String((a.payload as Record<string, any>).content ?? '').slice(0, 1200)}`).join('\n'),
    ].join('\n'),
    onlyTools: ['insight_suggest', 'memory_search', 'memory_read'],
  })
}
