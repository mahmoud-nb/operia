import { tl } from '../i18n'
import type { Block, ChatRequest, ChatResponse } from './types'

// Fournisseur « Simulation » : aucune clé, aucun appel réseau, aucun coût.
// Il rejoue des scénarios déterministes pour que tout le circuit (plan, délégation,
// validations, journal) soit utilisable et testable hors ligne. Les contenus
// produits sont des gabarits clairement signalés, rédigés dans la langue de travail
// du business, comme le ferait un vrai modèle.

let seq = 0
const call = (name: string, input: Record<string, any>): Block => ({ type: 'tool_use', id: `sim_${Date.now()}_${++seq}`, name, input })
const text = (value: string): Block => ({ type: 'text', text: value })

function lastUserText(req: ChatRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const message = req.messages[i]!
    if (message.role !== 'user') continue
    const found = message.content.filter(b => b.type === 'text').map(b => (b as any).text).join('\n')
    if (found) return found
  }
  return ''
}

function calledTools(req: ChatRequest): string[] {
  return req.messages
    .filter(m => m.role === 'assistant')
    .flatMap(m => m.content.filter(b => b.type === 'tool_use').map(b => (b as any).name as string))
}

function firstClause(value: string, max = 60): string {
  const clause = value.split(/[.\n;:!?،؟]/)[0]?.trim() ?? ''
  return (clause || value.trim()).slice(0, max)
}

// Intentions reconnues en anglais, français et arabe.
const INTENTS = {
  acquisition: /client|prospect|lead|acquisition|vend|customer|sell|عملاء|عميل|زبائن|مبيعات/i,
  content: /post|contenu|content|linkedin|reddit|publication|réseau|reseau|social|منشور|محتوى|لينكد/i,
  competitors: /concurren|compet|marché|marche|market|منافس|السوق/i,
  roadmap: /roadmap|plan|priorit|objectif|goal|étape|etape|step|خارطة|خطة|أهداف/i,
}

export async function simulationChat(req: ChatRequest): Promise<ChatResponse> {
  const meta = req.meta ?? {}
  const lang: string = meta.language ?? 'en'
  const s = (key: string, params?: Record<string, unknown>) => tl(lang, `sim.${key}`, params)
  const notice = s('notice')
  const purpose: string = meta.purpose ?? 'agent.step'
  const business = meta.business ?? { name: '', activity: '' }
  const agents: { slug: string, name: string }[] = meta.agents ?? []
  const has = (name: string) => Boolean(req.tools?.some(tool => tool.name === name))
  const done = calledTools(req)
  const first = done.length === 0
  const user: string = meta.task ?? lastUserText(req)
  const pick = (...slugs: string[]) => slugs.find(slug => agents.some(a => a.slug === slug))

  let content: Block[] = []

  switch (purpose) {
    case 'discovery.extract': {
      if (first && has('knowledge_save')) {
        content = [call('knowledge_save', {
          summary: `${business.name} — ${business.activity || s('extract.noActivity')}`.slice(0, 400),
          docs: {
            identity: `## ${s('extract.positioning')}\n${business.activity || s('extract.noActivity')}\n\n${notice}`,
          },
          entities: business.activity
            ? [{ type: 'product', name: business.name, summary: business.activity.slice(0, 240), data: {} }]
            : [],
          relations: [],
          questions: [
            { topic: 'customers', priority: 1, question: s('extract.q1'), why: s('extract.w1') },
            { topic: 'market', priority: 1, question: s('extract.q2'), why: s('extract.w2') },
            { topic: 'offer', priority: 1, question: s('extract.q3'), why: s('extract.w3') },
            { topic: 'market', priority: 2, question: s('extract.q4'), why: s('extract.w4') },
          ],
        })]
      }
      else {
        content = [text(s('extract.done'))]
      }
      break
    }

    case 'memory.integrate': {
      if (first && has('memory_write')) {
        const topic: string = meta.topic ?? 'identity'
        const answer: string = meta.answer ?? user
        content = [call('memory_write', { section: topic, mode: 'append', content: `### ${meta.question ?? s('integrate.heading')}\n${answer}`, reason: s('integrate.reason') })]
        const type = ({ customers: 'segment', market: 'competitor', offer: 'offer', goals: 'goal', resources: 'tool' } as Record<string, string>)[topic]
        if (type && has('entity_save') && answer.trim()) {
          content.push(call('entity_save', { type, name: firstClause(answer), summary: answer.slice(0, 300) }))
        }
      }
      else {
        content = [text(s('integrate.done'))]
      }
      break
    }

    case 'orchestrator.turn': {
      if (!first) {
        content = [text(done.includes('mission_propose') ? s('turn.planProposed') : s('turn.noted'))]
        break
      }
      const step = (agent: string | undefined, key: string, skill?: string) =>
        agent ? [{ agent, title: s(`${key}.title`), task: s(`${key}.task`), why: s(`${key}.why`), ...(skill ? { skill } : {}), expected: s('expected') }] : []
      let mission: Record<string, any> | null = null

      if (INTENTS.acquisition.test(user)) {
        mission = {
          title: s('acquisition.title'),
          objective: user,
          rationale: s('acquisition.rationale'),
          deliverables: [s('acquisition.d1'), s('acquisition.d2'), s('acquisition.d3'), s('acquisition.d4')],
          steps: [
            ...step(pick('product-strategist'), 'acquisition.s1', 'positioning'),
            ...step(pick('market-analyst'), 'acquisition.s2', 'market-analysis'),
            ...step(pick('lead-researcher'), 'acquisition.s3', 'prospect-research'),
            ...step(pick('social-media-manager', 'content-strategist'), 'acquisition.s4', 'linkedin-post'),
          ],
        }
      }
      else if (INTENTS.content.test(user)) {
        mission = {
          title: s('content.title'),
          objective: user,
          rationale: s('content.rationale'),
          deliverables: [s('content.d1'), s('content.d2')],
          steps: [
            ...step(pick('content-strategist'), 'content.s1', 'content-strategy'),
            ...step(pick('social-media-manager', 'content-strategist'), 'content.s2', 'linkedin-post'),
          ],
        }
      }
      else if (INTENTS.competitors.test(user)) {
        mission = {
          title: s('competitors.title'),
          objective: user,
          rationale: s('competitors.rationale'),
          deliverables: [s('competitors.d1'), s('competitors.d2')],
          steps: [
            ...step(pick('market-analyst'), 'competitors.s1', 'competitor-analysis'),
            ...step(pick('product-strategist'), 'competitors.s2', 'positioning'),
          ],
        }
      }
      else if (INTENTS.roadmap.test(user)) {
        mission = {
          title: s('roadmap.title'),
          objective: user,
          rationale: s('roadmap.rationale'),
          deliverables: [s('roadmap.d1'), s('roadmap.d2')],
          steps: [...step(pick('planner'), 'roadmap.s1', 'roadmap-planning')],
        }
      }

      if (mission && mission.steps.length && has('mission_propose')) {
        content = [call('mission_propose', mission)]
      }
      else if (user.length > 60 && !/[?؟]/.test(user) && has('memory_write')) {
        content = [call('memory_write', { section: 'results', mode: 'append', content: `### ${s('turn.noteHeading')}\n${user}`, reason: s('turn.noteReason') })]
      }
      else {
        content = [text(`${s('turn.intro', { name: business.name })}\n\n${notice}\n\n${s('turn.examples')}`)]
      }
      break
    }

    case 'mission.consolidate': {
      const tasks: { id: string, title: string }[] = meta.tasks ?? []
      if (first && has('step_review') && tasks.length) {
        content = tasks.map(task => call('step_review', { task_id: task.id, score: 4, comment: s('consolidate.review') }))
      }
      else {
        content = [text(`## ${s('consolidate.title')}\n\n${notice}\n\n${tasks.map(task => `- **${task.title}** — ${s('consolidate.available')}`).join('\n')}\n\n### ${s('consolidate.next')}\n1. ${s('consolidate.n1')}\n2. ${s('consolidate.n2')}\n3. ${s('consolidate.n3')}`)]
      }
      break
    }

    case 'onboarding.activate': {
      if (first && has('activation_save')) {
        const goal = (n: number, target: string, deadline: number) => ({ name: s(`activation.g${n}`), metric: s(`activation.m${n}`), target, deadline: s('activation.days', { n: deadline }) })
        const item = (n: number, horizon: string, agent: string, skill: string | undefined, priority: number) =>
          ({ title: s(`activation.r${n}`), description: s(`activation.r${n}d`), horizon, agent, ...(skill ? { skill } : {}), priority })
        content = [call('activation_save', {
          goals: [goal(1, '1', 30), goal(2, '20', 60), goal(3, '2', 90)],
          roadmap: [
            item(1, 'now', '', undefined, 1),
            item(2, 'now', pick('product-strategist') ?? '', 'positioning', 1),
            item(3, 'now', pick('market-analyst') ?? '', 'competitor-analysis', 2),
            item(4, 'next', pick('content-strategist') ?? '', 'content-strategy', 2),
            item(5, 'next', pick('lead-researcher') ?? '', 'prospect-research', 2),
            item(6, 'later', pick('reporting-analyst', 'planner') ?? '', 'weekly-report', 3),
          ],
        })]
      }
      else {
        content = [text(s('activation.done'))]
      }
      break
    }

    case 'workflow.draft': {
      // Brouillon : deux ou trois étapes confiées aux agents de l'équipe selon l'intention.
      if (first && has('workflow_draft')) {
        // Intention lue dans la description seulement (la consigne cite tous les agents).
        const wish = user.split('## Description').pop() ?? user
        const topic = firstClause(wish, 50)
        const lead = INTENTS.content.test(wish) ? pick('content-strategist', 'social-media-manager')
          : INTENTS.acquisition.test(wish) ? pick('lead-researcher', 'prospecting-agent', 'account-analyst')
            : INTENTS.competitors.test(wish) ? pick('market-analyst') : pick('product-strategist', 'planner')
        const finisher = pick('planner', 'product-strategist', 'content-strategist')
        const opener = lead ?? agents[0]?.slug ?? ''
        const steps = [
          { title: s('draft.step1'), agent: opener, skill: '', task: s('draft.task1', { topic: '{{topic}}' }), expected: s('draft.expected1'), why: s('draft.why1') },
          ...(finisher && finisher !== opener ? [{ title: s('draft.step2'), agent: finisher, skill: '', task: s('draft.task2'), expected: s('draft.expected2'), why: s('draft.why2') }] : []),
        ]
        content = [call('workflow_draft', {
          title: s('draft.title', { topic }),
          description: s('draft.description'),
          objective: s('draft.objective', { topic: '{{topic}}' }),
          params: [{ key: 'topic', label: s('draft.param'), required: true }],
          steps,
          deliverables: [s('draft.deliverable1'), s('draft.deliverable2')],
        })]
      }
      else {
        content = [text(s('draft.done'))]
      }
      break
    }

    case 'results.collect': {
      // Lecture des résultats : un outil de lecture par élément, choisi d'après son nom,
      // puis enregistrement des chiffres trouvés dans les réponses (JSON) des connecteurs.
      const items: { ref: string, kind: string, label: string }[] = meta.items ?? []
      const reads = (req.tools ?? []).filter(t => t.name.startsWith('mcp__'))
      const pattern = (kind: string) => (kind === 'publication' ? /post|stat|engag|social/i : kind === 'email' ? /mail|inbox|message|repl|thread/i : kind === 'page' ? /console|seo|page|ranking/i : /revenue|metric|kpi|report|value|sales|figure/i)
      if (done.includes('result_record') || done.includes('indicator_value')) {
        content = [text(s('collect.done'))]
      }
      else if (first) {
        content = items.flatMap((item) => {
          const read = reads.find(t => pattern(item.kind).test(t.name))
          return read ? [call(read.name, { query: item.label, ref: item.ref })] : []
        })
        if (!content.length) content = [text(s('collect.none'))]
      }
      else {
        const uses = new Map<string, Record<string, any>>()
        for (const message of req.messages) {
          for (const block of message.content) if (block.type === 'tool_use') uses.set((block as any).id, (block as any).input ?? {})
        }
        const results = req.messages.at(-1)?.content.filter(b => b.type === 'tool_result') ?? []
        for (const result of results) {
          const input = uses.get((result as any).toolUseId) ?? {}
          const item = items.find(i => i.ref === input.ref)
          let data: Record<string, any> = {}
          try { data = JSON.parse(String((result as any).content)) }
          catch { continue }
          if (!item || !data || typeof data !== 'object') continue
          const evidence = `${s('collect.read')}: ${JSON.stringify(data).slice(0, 160)}`
          if (item.kind === 'indicator' && typeof data.value === 'number') content.push(call('indicator_value', { ref: item.ref, value: data.value, date: data.date ?? '', evidence }))
          else if (item.kind === 'email' && typeof data.replied === 'boolean') content.push(call('result_record', { ref: item.ref, replied: data.replied, ...(data.sentiment ? { sentiment: data.sentiment } : {}), ...(typeof data.meeting === 'boolean' ? { meeting: data.meeting } : {}), evidence }))
          else if (item.kind === 'publication' || item.kind === 'page') {
            const keys = item.kind === 'page' ? ['impressions', 'clicks', 'position', 'sessions', 'leads'] : ['impressions', 'reactions', 'comments', 'shares', 'clicks', 'leads']
            const counters = Object.fromEntries(keys.filter(k => typeof data[k] === 'number').map(k => [k, data[k]]))
            if (Object.keys(counters).length) content.push(call('result_record', { ref: item.ref, ...counters, evidence }))
          }
        }
        if (!content.length) content = [text(s('collect.none'))]
      }
      break
    }

    case 'advisor.review': {
      if (first && has('insight_suggest')) {
        content = [call('insight_suggest', { kind: 'opportunity', priority: 2, title: s('advisor.title'), detail: s('advisor.detail'), why: s('advisor.why') })]
      }
      else {
        content = [text(s('advisor.done'))]
      }
      break
    }

    case 'orchestrator.advice': {
      // Avis sur un élément en attente : relecture d'un contenu ou réponse suggérée.
      if (first && has('advice_save')) {
        content = [call('advice_save', meta.subject === 'question'
          ? {
              verdict: 'unknown',
              summary: s('advice.questionSummary'),
              points: [{ kind: 'warn', text: s('advice.warn') }, { kind: 'tip', text: s('advice.tip') }],
              suggestion: s('advice.answer', { name: business.name }),
              sources: [],
            }
          : {
              verdict: 'edit',
              summary: s('advice.approvalSummary'),
              points: [{ kind: 'ok', text: s('advice.ok') }, { kind: 'warn', text: s('advice.warn') }, { kind: 'tip', text: s('advice.tip') }],
              suggestion: meta.content ? `${String(meta.content).trim()}\n\n${s('advice.addition')}` : '',
              sources: [],
            })]
      }
      else {
        content = [text(s('advice.done'))]
      }
      break
    }

    case 'mission.condition': {
      // Condition d'une étape : remplie s'il y a des résultats précédents, sauf si elle
      // exprime une absence (« aucun prospect trouvé ») — règle simple et prévisible.
      if (first && has('condition_check')) {
        const condition = String(meta.condition ?? '')
        const absence = /\b(no|none|nothing|without|never|aucun|aucune|rien|sans|jamais|pas de)\b/i.test(condition) || /(^|\s)(لا|لم|بدون)(\s|$)/.test(condition)
        const met = Number(meta.results ?? 0) > 0 && !absence
        content = [call('condition_check', { met, reason: s(met ? 'condition.met' : 'condition.notMet', { condition: firstClause(condition, 80) }) })]
      }
      else {
        content = [text(s('condition.done'))]
      }
      break
    }

    case 'agent.improve': {
      if (first && has('agent_revision_save')) {
        content = [call('agent_revision_save', {
          instructions: `${meta.instructions ?? ''}\n\n## ${s('improve.heading')}\n- ${s('improve.line', { feedback: String(meta.feedback ?? '').slice(0, 300) })}`,
          reason: s('improve.reason'),
        })]
      }
      else {
        content = [text(s('improve.done'))]
      }
      break
    }

    default: {
      // Étape de mission exécutée par un agent spécialisé.
      const agent: string = meta.agent ?? ''
      const skill: string = meta.skill ?? ''
      const task: string = meta.task ?? user
      if (first) {
        if (has('submit_for_approval') && /email|outreach/.test(skill)) {
          // Prise de contact : un email, dont on mesurera la réponse.
          content.push(call('submit_for_approval', {
            type: 'email',
            channel: 'Email',
            target: s('step.prospectName'),
            title: s('step.emailTitle', { name: s('step.prospectName') }),
            summary: s('step.emailSummary'),
            content: s('step.emailContent', { name: business.name }),
            checks: [s('step.check1'), s('step.check2'), s('step.check3')],
          }))
        }
        else if (has('submit_for_approval') && /post|content|social|email|outreach/.test(`${agent} ${skill}`) && !/strategy/.test(skill)) {
          content.push(call('submit_for_approval', {
            type: 'publication',
            channel: skill.includes('reddit') ? 'Reddit' : 'LinkedIn',
            title: s('step.postTitle', { name: business.name }),
            summary: s('step.postSummary'),
            content: s('step.postContent', { name: business.name }),
            checks: [s('step.check1'), s('step.check2'), s('step.check3')],
          }))
        }
        else if (has('entity_save') && /lead|prospect/.test(`${agent} ${skill}`)) {
          content.push(call('entity_save', { type: 'prospect', name: s('step.prospectName'), summary: s('step.prospectSummary'), data: { score: 70 } }))
        }
        else if (has('entity_save') && /competitor/.test(skill)) {
          content.push(call('entity_save', { type: 'competitor', name: s('step.competitorName'), summary: s('step.competitorSummary') }))
        }
      }
      if (!content.length) {
        content = [text(`## ${meta.title || s('step.deliverable')}\n\n${notice}\n\n**${s('step.received')}** ${task.slice(0, 500)}\n\n### ${s('step.wouldProduce')}\n- ${s('step.p1', { name: business.name })}\n- ${s('step.p2')}\n- ${s('step.p3')}\n\n### ${s('consolidate.next')}\n1. ${s('step.n1')}\n2. ${s('step.n2')}`)]
      }
    }
  }

  const inputChars = req.system.length + req.messages.reduce((sum, m) => sum + JSON.stringify(m.content).length, 0)
  const outputChars = JSON.stringify(content).length
  return {
    content,
    stop: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end',
    model: 'simulation',
    usage: { input: Math.ceil(inputChars / 4), output: Math.ceil(outputChars / 4), cacheRead: 0, cacheWrite: 0 },
  }
}
