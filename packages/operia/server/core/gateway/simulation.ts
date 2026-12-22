import { db } from '../db'
import { tl } from '../i18n'
import { buildMission } from '../simulation/missions'
import { pause } from '../simulation/pace'
import { mergeGoals } from '../simulation/goals'
import { packOf } from '../simulation/packs'
import { isEdgeQuestion, loadProfile } from '../simulation/profile'
import { describe, draftProspects, fromProspect } from '../simulation/prospects'
import { clip, listItems, prices } from '../simulation/text'
import type { Pack, Profile } from '../simulation/types'
import type { Block, ChatRequest, ChatResponse } from './types'

// Fournisseur « Simulation » : aucune clé, aucun appel réseau, aucun coût.
// Il joue le rôle du modèle avec des règles prévisibles : tout le circuit (plan,
// délégation, validations, journal) fonctionne hors ligne. Les livrables s'appuient sur
// ce que l'utilisateur a réellement dit de son business (voir simulation/profile.ts) ;
// ce qui est inventé (prospects, réactions) est toujours marqué comme simulé.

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

/** Outils déjà appelés pendant cette exécution (l'historique de la conversation n'en contient pas). */
function calledTools(req: ChatRequest): string[] {
  return req.messages
    .filter(m => m.role === 'assistant')
    .flatMap(m => m.content.filter(b => b.type === 'tool_use').map(b => (b as any).name as string))
}

// Intentions reconnues en anglais, français et arabe.
const INTENTS = {
  followup: /relanc|follow.?up|prise de contact|premier contact|first contact|متابعة|تواصل أولى/i,
  acquisition: /client|prospect|lead|acquisition|vend|customer|sell|عملاء|عميل|زبائن|مبيعات/i,
  content: /post|contenu|content|linkedin|reddit|publication|réseau|reseau|social|منشور|محتوى|لينكد/i,
  competitors: /concurren|compet|marché|marche|market|منافس|السوق/i,
  presence: /présence|presence|référencement|\bseo\b|site web|website|google|موقع إلكتروني|حضور|محركات البحث/i,
  roadmap: /roadmap|plan|priorit|objectif|goal|étape|etape|step|tâche|task|خارطة|خطة|أهداف|مهام/i,
}
/** Une question attend une réponse ; une demande d'action attend un plan. */
const QUESTION = /[?؟]|^\s*(?:qu['’]|(?:quel\p{L}*|que|qui|comment|combien|pourquoi|où|est-ce|ai-je|what|which|who|how|why|where|do i|should|ما|من|كيف|كم|لماذا|أين|هل|أي)(?!\p{L}))/iu
const ACTION = /trouve|prépar|prepar|analys|constru|découp|rédig|écri|lance|compar|améliore|je veux|j['’]aimerais|aide-moi à|propose|find|write|build|create|launch|draft|improve|i want|help me|أريد|جد|حضّر|حضر|اكتب|حلّل|حلل|ابنِ|ابن |قارن|أطلق|حسّن/i
const ABOUT = {
  approvals: /validation|valider|approv|موافق/i,
  costs: /coût|cout|dépens|modèle|cost|spend|\bmodel|تكلف|نموذج/i,
  memory: /mémoire|memoire|contexte|ce que tu sais|sais-tu|connais|manque|memory|context|you know|missing|ذاكرة|تعرف|ينقص/i,
  team: /agent|équipe|team|وكيل|وكلاء|فريق/i,
  prospects: /prospect|client|pipeline|lead|customer|عميل|عملا/i,
  next: /concentr|priorit|premier|première|faire|focus|next|first|should|أركز|أولوي|أبدأ/i,
  status: /point|bilan|résum|résultat|où en|status|summary|result|going|recap|ملخص|نتائج|وضع/i,
}

/** Ce que l'utilisateur rapporte : un prospect signé, perdu, rencontré ; un chiffre à enregistrer. */
function reportedFact(user: string, profile: Profile): Block | null {
  const lower = user.toLowerCase()
  const prospect = profile.prospects.find(p => p.name.length > 2 && lower.includes(p.name.toLowerCase()))
  if (prospect && !ACTION.test(user)) {
    const stage = /sign|devenu client|gagné|a accepté|won|closed|became a customer|وقّع|وقع|أصبح عميل/i.test(user)
      ? 'customer'
      : /perdu|refus|pas intéress|lost|declined|not interested|رفض|خسر/i.test(user)
        ? 'lost'
        : /répondu|rendez-vous|rencontr|discut|replied|meeting|met with|talk|رد|موعد|التقي/i.test(user) ? 'discussion' : null
    if (stage) return call('prospect_update_stage', { prospect: prospect.name, stage, note: clip(user, 300) })
  }
  const number = user.match(/\d[\d\s.,]*/)?.[0]
  const indicator = number && !QUESTION.test(user)
    ? profile.indicators.find(i => i.manual && i.name.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 3).some(w => lower.includes(w)))
    : null
  if (indicator && number) {
    const value = Number(number.replace(/\s/g, '').replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.').replace(/\.$/, ''))
    if (Number.isFinite(value)) return call('indicator_record', { indicator: indicator.name, value, note: clip(user, 200) })
  }
  return null
}

/** Réponse à une question, à partir des faits enregistrés. */
function answerQuestion(user: string, p: Profile, pack: Pack): string {
  if (ABOUT.approvals.test(user)) return pack.chat.approvals(p)
  if (ABOUT.costs.test(user)) return pack.chat.costs
  if (ABOUT.memory.test(user)) return pack.chat.memory(p)
  if (ABOUT.team.test(user) && !ABOUT.status.test(user)) return pack.chat.team(p)
  if (ABOUT.prospects.test(user)) return pack.chat.prospects(p)
  if (ABOUT.next.test(user)) return pack.chat.next(p)
  return pack.chat.status(p)
}

/** Ajoute à un livrable ce qui a été supposé, et la mention de simulation. */
function finish(p: Profile, pack: Pack, title: string, body: string, uses: (keyof Profile['assumed'])[]): string {
  const assumed = uses.filter(key => p.assumed[key]).map(key => pack.assumedLabels[key])
  return [`## ${title}`, body, assumed.length ? pack.assumedNote(assumed) : '', pack.footer].filter(Boolean).join('\n\n')
}

/** Famille de travail d'une étape : d'après son skill, sinon l'agent qui l'exécute. */
function kindOf(skill: string, agent: string): string {
  if (skill) return skill
  return ({ 'product-strategist': 'positioning', 'market-analyst': 'market-analysis', 'lead-researcher': 'prospect-research', 'prospecting-agent': 'outreach-email', 'social-media-manager': 'linkedin-post' } as Record<string, string>)[agent] ?? ''
}

export async function simulationChat(req: ChatRequest): Promise<ChatResponse> {
  const meta = req.meta ?? {}
  const lang: string = meta.language ?? 'en'
  const pack = packOf(lang)
  const s = (key: string, params?: Record<string, unknown>) => tl(lang, `sim.${key}`, params)
  const purpose: string = meta.purpose ?? 'agent.step'
  const agents: { slug: string, name: string }[] = meta.agents ?? []
  const has = (name: string) => Boolean(req.tools?.some(tool => tool.name === name))
  const done = calledTools(req)
  const first = done.length === 0
  const user: string = meta.task ?? lastUserText(req)
  const pick = (...slugs: string[]) => slugs.find(slug => agents.some(a => a.slug === slug))
  const profile = await loadProfile(String(meta.business?.id ?? ''), lang)
  await pause(purpose, String(meta.business?.id ?? ''))

  let content: Block[] = []

  switch (purpose) {
    case 'discovery.extract': {
      if (first && has('knowledge_save')) {
        // L'activité dit souvent déjà à qui l'on vend : inutile de le redemander.
        const segments = segmentsIn(profile.activity)
        const found = prices(String(meta.material ?? ''))
        const facts = pack.extract(profile, { segments, prices: found.slice(0, 6) })
        const questions = pack.questions(profile)
        const ask = (topic: string, key: keyof typeof questions, priority: number) => ({ topic, priority, question: questions[key].question, why: questions[key].why })
        content = [call('knowledge_save', {
          summary: facts.summary.slice(0, 500),
          docs: Object.fromEntries(Object.entries({ identity: facts.identity, offer: facts.offer, customers: facts.customers }).filter(([, value]) => value)),
          entities: [
            ...(profile.activity ? [{ type: 'product', name: profile.name, summary: clip(profile.activity, 240), data: found[0] ? { pricing: found[0] } : {} }] : []),
            ...segments.map(name => ({ type: 'segment', name, summary: facts.segmentSummary(name), data: {} })),
          ],
          relations: profile.activity ? segments.map(name => ({ from: { type: 'product', name: profile.name }, to: { type: 'segment', name }, type: 'targets' })) : [],
          questions: [
            ...(segments.length ? [] : [ask('customers', 'customers', 1)]),
            ask('market', 'competitors', 1),
            ...(found.length ? [] : [ask('offer', 'pricing', 1)]),
            ask('market', 'edge', 2),
            ask('goals', 'goals', 2),
          ],
        })]
      }
      else {
        content = [text(pack.extract(profile, { segments: [], prices: [] }).done)]
      }
      break
    }

    case 'memory.integrate': {
      if (first && has('memory_write')) {
        const topic: string = meta.topic ?? 'identity'
        const answer: string = String(meta.answer ?? user).trim()
        const question: string = meta.question ?? s('integrate.heading')
        content = [call('memory_write', { section: topic, mode: 'append', content: `### ${question}\n${answer}`, reason: s('integrate.reason') })]
        // Les avantages décrivent l'entreprise : ils ne créent pas de concurrent.
        const type = topic === 'market' && isEdgeQuestion(question)
          ? undefined
          : ({ customers: 'segment', market: 'competitor', offer: 'offer', goals: 'goal', resources: 'tool' } as Record<string, string>)[topic]
        if (type && has('entity_save') && answer) {
          const items = listItems(answer, { max: type === 'goal' ? 3 : 5, length: type === 'goal' || type === 'offer' ? 80 : 60 })
          for (const item of items) {
            const price = type === 'offer' ? prices(item)[0] ?? prices(answer)[0] : undefined
            // « Site vitrine à 1 900 € » : le prix a son propre champ.
            const bare = price ? item.replace(price, '').replace(/[\s,:–-]*(?:\sà partir de|\sdès|\sà|\sfrom|\sat|\sfor|\sبسعر|\sمقابل)?[\s,:–-]*$/iu, '').trim() : item
            // Une liste ne décrit aucun de ses éléments : la réponse entière reste dans la mémoire.
            const summary = type === 'offer' || (items.length === 1 && item !== answer.replace(/[.\s]+$/, '')) ? clip(answer, 300) : ''
            content.push(call('entity_save', { type, name: bare.length > 2 ? bare : item, summary, ...(price ? { data: { pricing: price } } : {}) }))
          }
        }
      }
      else {
        content = [text(s('integrate.done'))]
      }
      break
    }

    case 'orchestrator.turn': {
      if (!first) {
        const last = done.at(-1)
        const input = lastInput(req)
        content = [text(
          last === 'mission_propose'
            ? pack.planReady({ title: String(input.title ?? ''), steps: (input.steps ?? []).length }, missingNote(profile, pack, user))
            : last === 'prospect_update_stage'
              ? pack.chat.stage(String(input.prospect), String(input.stage))
              : last === 'indicator_record' ? pack.chat.indicator(String(input.indicator), String(input.value)) : pack.chat.noted,
        )]
        break
      }
      const fact = reportedFact(user, profile)
      if (fact && has((fact as any).name)) {
        content = [fact]
        break
      }
      const wantsAnswer = QUESTION.test(user) && !ACTION.test(user)
      const plan = wantsAnswer ? null : planFor(user)
      const mission = plan ? buildMission(pack.plans[plan](profile, clip(user, 200)), agents, user) : null
      if (mission?.steps.length && has('mission_propose')) content = [call('mission_propose', mission)]
      else if (wantsAnswer || Object.values(ABOUT).some(about => about.test(user))) content = [text(answerQuestion(user, profile, pack))]
      else if (user.length > 60 && has('memory_write')) content = [call('memory_write', { section: 'results', mode: 'append', content: `### ${pack.chat.noteHeading}\n${user}`, reason: pack.chat.noteReason })]
      else content = [text(pack.chat.intro(profile))]
      break
    }

    case 'mission.consolidate': {
      const tasks: { id: string, title: string }[] = meta.tasks ?? []
      if (first && has('step_review') && tasks.length) {
        content = tasks.map((task, index) => call('step_review', { task_id: task.id, score: index % 3 === 1 ? 5 : 4, comment: pack.consolidate.review }))
      }
      else {
        content = [text(await consolidation(String(meta.missionId ?? ''), tasks, profile, pack))]
      }
      break
    }

    case 'onboarding.activate': {
      const proposal = pack.activation(profile)
      const plan = { ...proposal, goals: mergeGoals(proposal.goals, profile.wishes) }
      if (first && has('activation_save')) {
        content = [call('activation_save', {
          goals: plan.goals,
          roadmap: plan.roadmap.map(({ agents: wanted, skill, ...item }) => {
            const agent = pick(...wanted) ?? ''
            return { ...item, agent, ...(agent && skill ? { skill } : {}) }
          }),
        })]
      }
      else {
        content = [text(plan.done)]
      }
      break
    }

    case 'workflow.draft': {
      // Brouillon : deux ou trois étapes confiées aux agents de l'équipe selon l'intention.
      if (first && has('workflow_draft')) {
        // Intention lue dans la description seulement (la consigne cite tous les agents).
        const wish = user.split('## Description').pop() ?? user
        const topic = clip(wish.split(/[.\n;:!?،؟]/)[0] || wish, 50)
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
      content = first && has('insight_suggest')
        ? pack.review(profile).map(item => call('insight_suggest', { priority: 2, ...item }))
        : [text(pack.reviewDone)]
      break
    }

    case 'orchestrator.advice': {
      // Avis sur un élément en attente : relecture d'un contenu ou réponse suggérée.
      if (first && has('advice_save')) {
        content = [call('advice_save', adviceOn(meta, profile, pack))]
      }
      else {
        content = [text(pack.advice.done)]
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
        content = [call('condition_check', { met, reason: s(met ? 'condition.met' : 'condition.notMet', { condition: clip(condition, 80) }) })]
      }
      else {
        content = [text(s('condition.done'))]
      }
      break
    }

    case 'approval.revise': {
      // Nouvelle version : la remarque est reportée dans le texte, avant sa conclusion.
      if (first && has('revision_submit')) {
        const parts = String(meta.content ?? '').split(/\n{2,}/)
        const line = s('revise.line', { note: clip(String(meta.note ?? ''), 200) })
        content = [call('revision_submit', { content: (parts.length > 1 ? [...parts.slice(0, -1), line, parts.at(-1)] : [line, ...parts]).join('\n\n'), changes: s('revise.changes', { note: clip(String(meta.note ?? ''), 200) }), checks: pack.checks })]
      }
      else {
        content = [text(s('revise.done'))]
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
      content = agentStep({ profile, pack, meta, user, done, has })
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

/** Clients cités dans l'activité : « … qui livre les restaurants, hôtels et bureaux de Lyon ». */
function segmentsIn(activity: string): string[] {
  const match = activity.match(/(?:\bpour|auprès d(?:e|es|u)|aux|livr\S+|équip\S+|accompagn\S+|fourni\S+|\bfor|\bto|serv\S+|suppl\S+|help\S*|deliver\S*|لفائدة|لصالح)\s+((?:les|des|the|our|nos)?\s*[^.;:!?،]{4,140})/i)
  if (!match) return []
  const phrase = match[1]!.split(/,\s*(?:auto|avec|sans|with|without|et propos|en |which|qui )/i)[0]!
  // Le lieu et les compléments ne font pas partie du nom d'une clientèle.
  return listItems(phrase, { max: 4, length: 45 })
    .map(item => item.replace(/\s+(?:de|du|à|en|in|of|sur)\s+\p{Lu}.*$/u, '').trim())
    .filter(item => item.split(/\s+/).length <= 5 && item.length > 2 && !/^(?:vous|nous|the|les|applications?|web)$/i.test(item))
}

type PlanId = keyof Pack['plans']
function planFor(user: string): PlanId | null {
  if (INTENTS.followup.test(user)) return 'followup'
  if (INTENTS.content.test(user) && !/client|customer|عملاء/i.test(user)) return 'content'
  if (INTENTS.competitors.test(user) && !/client|customer|عملاء/i.test(user)) return 'competitors'
  if (INTENTS.presence.test(user)) return 'presence'
  if (INTENTS.acquisition.test(user) && ACTION.test(user)) return 'acquisition'
  if (INTENTS.roadmap.test(user) && ACTION.test(user)) return 'roadmap'
  return INTENTS.acquisition.test(user) && !QUESTION.test(user) ? 'acquisition' : null
}

/** Un agent utile manque à l'équipe : l'orchestrateur le dit au lieu de promettre l'impossible. */
function missingNote(profile: Profile, pack: Pack, user: string): string {
  const plan = planFor(user)
  const needed = plan ? pack.plans[plan](profile, user).missingAgent : undefined
  if (!needed || profile.team.some(agent => agent.slug === needed)) return ''
  return pack.missingAgent(ROLE_NAMES[profile.language]?.[needed] ?? ROLE_NAMES.en![needed] ?? needed)
}
const ROLE_NAMES: Record<string, Record<string, string>> = {
  en: { 'lead-researcher': 'Lead researcher', 'prospecting-agent': 'Prospecting' },
  fr: { 'lead-researcher': 'Recherche de prospects', 'prospecting-agent': 'Prospection' },
  ar: { 'lead-researcher': 'البحث عن العملاء المحتملين', 'prospecting-agent': 'التواصل التجاري' },
}

function lastInput(req: ChatRequest): Record<string, any> {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const use = req.messages[i]!.content.filter(b => b.type === 'tool_use').at(-1)
    if (use) return (use as any).input ?? {}
  }
  return {}
}

/** Synthèse d'une mission : l'essentiel de chaque étape, ce qui attend l'utilisateur, la suite. */
async function consolidation(missionId: string, tasks: { id: string, title: string }[], profile: Profile, pack: Pack): Promise<string> {
  const mission = missionId ? await db().mission.findUnique({ where: { id: missionId }, include: { tasks: { select: { id: true, output: true } } } }) : null
  const approvals = missionId ? await db().approval.count({ where: { missionId, status: 'pending' } }) : 0
  const since = mission?.startedAt ?? new Date()
  const added = await db().entity.findMany({ where: { businessId: profile.id, type: 'prospect', createdAt: { gte: since } }, select: { name: true } })
  // Chaque livrable commence par une phrase « En bref — … » : c'est elle qui est reprise ici.
  const gist = (id: string) => mission?.tasks.find(task => task.id === id)?.output.match(/\*\*[^*]+\*\* — (.+)/)?.[1] ?? pack.consolidate.none
  const c = pack.consolidate
  const waiting = [approvals ? c.approvals(approvals) : '', added.length ? c.prospects(added.map(e => e.name)) : ''].filter(Boolean)
  const next = [
    approvals ? c.steps.publish : '',
    added.length && !approvals ? c.steps.contact : '',
    approvals ? c.steps.time : '',
    profile.missing.length ? c.steps.memory : c.steps.roadmap,
  ].filter(Boolean).slice(0, 3)
  return [
    `## ${c.title}`,
    tasks.map(task => `- **${task.title}** : ${gist(task.id)}`).join('\n'),
    waiting.length ? `### ${c.waiting}\n${waiting.map(line => `- ${line}`).join('\n')}` : '',
    `### ${c.next}\n${next.map((line, i) => `${i + 1}. ${line}`).join('\n')}`,
  ].filter(Boolean).join('\n\n')
}

function adviceOn(meta: Record<string, any>, profile: Profile, pack: Pack): Record<string, any> {
  if (meta.subject === 'question') {
    const question = String(meta.question ?? '')
    const known = Object.values(pack.questions(profile)).find(q => q.question === question)
    return {
      verdict: 'answer',
      summary: pack.advice.question,
      points: [{ kind: 'tip', text: pack.advice.questionTip }],
      suggestion: known?.answer ?? pack.answerFor(profile, isEdgeQuestion(question) ? 'identity' : String(meta.topic ?? 'identity')),
      sources: [],
    }
  }
  const content = String(meta.content ?? '')
  if (meta.deal) return { verdict: 'approve', ...pack.advice.deal, suggestion: '', sources: [] }
  // Une question à la fin d'un post, un créneau dans un email : c'est ce que l'avis demande d'ajouter.
  const asks = /[?؟]\s*$/.test(content)
  const dated = /\d{1,2}\s?(?:h\b|am\b|pm\b)|الساعة/i.test(content)
  if (meta.approvalType === 'publication' && asks) return { verdict: 'approve', ...pack.advice.ready.post, suggestion: '', sources: [] }
  if (meta.approvalType === 'email' && dated) return { verdict: 'approve', ...pack.advice.ready.email, suggestion: '', sources: [] }
  if (meta.approvalType === 'publication') return { verdict: 'edit', ...pack.advice.post(profile, content), sources: [] }
  if (meta.approvalType === 'email') {
    const advice = pack.advice.email(profile, content)
    return { verdict: advice.suggestion === content ? 'approve' : 'edit', ...advice, suggestion: advice.suggestion === content ? '' : advice.suggestion, sources: [] }
  }
  return { verdict: 'approve', ...pack.advice.other, suggestion: '', sources: [] }
}

/** Étape de mission exécutée par un agent spécialisé : consulter, agir, livrer. */
function agentStep(run: { profile: Profile, pack: Pack, meta: Record<string, any>, user: string, done: string[], has: (name: string) => boolean }): Block[] {
  const { profile, pack, meta, user, done, has } = run
  const skill: string = meta.skill ?? ''
  const agent: string = meta.agent ?? ''
  const task: string = meta.task ?? user
  const title: string = meta.title || task.split('\n')[0]!.replace(/^#+\s*/, '')
  const kind = kindOf(skill, agent)
  const d = pack.deliverables

  // 1. L'agent consulte d'abord la mémoire.
  if (!done.length && has('memory_search')) return [call('memory_search', { query: clip(title, 80) })]

  const active = profile.prospects.filter(p => !['customer', 'lost'].includes(p.stage))
  // Organisation citée dans la consigne ou l'objectif ; sinon, pour une relance, ceux qui n'ont eu
  // qu'un message ; sinon les mieux notés. Personne n'est démarché deux fois en parallèle.
  const named = named_(`${title}\n${task}\n${meta.objective ?? ''}`, profile)
  const free = active.filter(p => !profile.awaiting.some(a => a.target === p.name && a.missionId !== meta.missionId))
  const fresh = free.filter(p => p.stage === 'new')
  const quiet = free.filter(p => p.stage === 'contacted' && (profile.sent[p.name] ?? 0) < 2)
  const queue = /relanc|follow|متابعة/i.test(title) && quiet.length ? quiet : fresh.length ? fresh : quiet
  const best = queue[0] ?? active[0]
  const target = named ?? (best ? fromProspect(profile, best) : draftProspects(profile, 1, 'contact')[0]!)
  // Une fois la publication soumise, le livrable parle d'elle, pas de la suivante.
  const turn = Math.max(0, profile.posts - (done.includes('submit_for_approval') ? 1 : 0))
  const post = pack.posts[turn % pack.posts.length]!(profile)
  const website = /article|blog|site web|website|landing|مقال|مدونة/i.test(`${title} ${task}`)
  const channel = kind === 'reddit-post' ? 'Reddit' : 'LinkedIn'
  const recipients = named || !queue.length ? [target] : queue.slice(0, 3).map(p => fromProspect(profile, p))
  const compose = (to: typeof target) => (active.some(p => p.name === to.name && p.stage !== 'new') ? pack.followUp(profile, to) : pack.email(profile, to))
  const acted = done.some(name => name !== 'memory_search')

  // 2. Il agit : enregistre des fiches ou soumet un contenu à validation.
  if (!acted) {
    if (/outreach|email/.test(kind) && has('submit_for_approval')) {
      return recipients.flatMap(to => [
        ...(has('entity_save') && !profile.prospects.some(p => p.name === to.name) ? [call('entity_save', prospectEntity(pack, to))] : []),
        call('submit_for_approval', { type: 'email', channel: 'Email', target: to.name, ...compose(to), checks: pack.checks }),
      ])
    }
    if (/post/.test(kind) && has('submit_for_approval')) {
      const article = website ? pack.article(profile) : null
      return [call('submit_for_approval', article
        ? { type: 'publication', channel: 'Website', title: article.title, summary: d.postNote(profile, post, 'Website').split('\n')[0]!.replace(/\*\*[^*]+\*\* — /, ''), content: article.content, keyword: article.keyword, checks: pack.checks }
        : { type: 'publication', channel, target: post.audience, title: post.title, summary: `${post.angle.charAt(0).toUpperCase()}${post.angle.slice(1)} · ${post.audience}`, content: post.content, checks: pack.checks })]
    }
    if (kind === 'prospect-research' && has('entity_save')) return draftProspects(profile, 5, String(meta.missionId ?? 'list')).map(p => call('entity_save', prospectEntity(pack, p)))
    if (/account-research|lead-qualification/.test(kind) && has('entity_save')) return [call('entity_save', prospectEntity(pack, target))]
    if (/competitor/.test(kind) && has('entity_save') && profile.assumed.competitors) return profile.competitors.map(name => call('entity_save', { type: 'competitor', name, summary: pack.competitorSummary(profile, name), data: { simulated: true } }))
  }

  // 3. Il livre.
  const recent = profile.prospects.filter(p => p.data.simulated && p.stage === 'new').slice(0, 5).map(p => fromProspect(profile, p))
  const body = ((): [string, (keyof Profile['assumed'])[]] => {
    switch (kind) {
      case 'positioning': return [d.positioning(profile), ['segments', 'edge', 'price']]
      case 'market-analysis': return [d.market(profile), ['segments']]
      case 'competitor-analysis': return [d.competitors(profile), ['competitors', 'edge']]
      case 'prospect-research': return [d.prospects(profile, recent.length ? recent : draftProspects(profile, 5, 'list')), ['segments']]
      case 'account-research': case 'lead-qualification': return [d.account(profile, target), ['edge']]
      case 'content-strategy': return [d.contentStrategy(profile), ['segments', 'edge']]
      case 'linkedin-post': case 'reddit-post': return [d.postNote(profile, post, website ? 'Website' : channel), ['edge']]
      case 'outreach-email': return [d.emailNote(profile, recipients.map(to => to.name)), ['edge', 'price']]
      case 'web-presence-audit': return [d.webPresence(profile), ['price']]
      case 'seo-audit': return [d.seo(profile), ['segments']]
      case 'roadmap-planning': return [d.roadmap(profile), []]
      case 'weekly-report': return [d.report(profile), []]
      case 'budget-planning': return [d.budget(profile), ['price']]
      case 'pricing-analysis': return [d.pricing(profile), ['price']]
      case 'tech-review': return [d.tech(profile), []]
      default: return [d.generic(profile, title, task), ['segments', 'edge']]
    }
  })()
  return [text(finish(profile, pack, title, ...body))]
}

const prospectEntity = (pack: Pack, p: ReturnType<typeof describe>) => ({
  type: 'prospect',
  name: p.name,
  summary: pack.prospectSummary(p),
  data: { score: p.score, segment: p.segment, size: p.size, contact: p.contact, need: p.need, ...(p.place ? { place: p.place } : {}), simulated: true },
})

/** Organisation nommée dans la consigne : prospect connu, ou nom donné dans un workflow (« Étude ciblée : … »). */
function named_(source: string, profile: Profile) {
  const lower = source.toLowerCase()
  const known = profile.prospects.find(p => p.name.length > 2 && lower.includes(p.name.toLowerCase()))
  if (known) return fromProspect(profile, known)
  const quoted = source.match(/(?::|sur|about|for|حول|عن)\s+[«"“]?\s?(\p{Lu}[\p{L}\p{N}&'’.-]*(?:\s+\p{Lu}[\p{L}\p{N}&'’.-]*){1,4})/u)?.[1]
  return quoted ? describe(profile, quoted.trim()) : null
}
