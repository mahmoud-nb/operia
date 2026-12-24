import { z } from 'zod'
import { budgetBlock } from './budget'
import { db, getSetting, setSetting } from './db'
import { emit, onEvent } from './bus'
import { fail, t, tl } from './i18n'
import { runAgent } from './runtime'
import { maintenance } from './transfer'
import type { ToolImpl } from './tools'

// Avis de l'orchestrateur sur ce qui attend l'utilisateur : un contenu à valider,
// une question à laquelle répondre. L'orchestrateur relit, vérifie dans la mémoire,
// fait au besoin quelques recherches sur le web, puis propose une recommandation,
// une version corrigée ou une réponse, avec ses sources. L'avis est consultatif :
// l'utilisateur garde la décision.
// Les avis sont préparés un par un et par business, en arrière-plan.

export type Subject = 'approval' | 'question'
export const SUBJECTS: Subject[] = ['approval', 'question']

const AUTO_KEY = 'advice.auto'

/** Préparation automatique des avis dès qu'un élément attend l'utilisateur (activée par défaut). */
export async function adviceAuto(): Promise<boolean> {
  return getSetting(AUTO_KEY, true)
}

export async function setAdviceAuto(value: boolean): Promise<void> {
  await setSetting(AUTO_KEY, Boolean(value))
}

/** L'élément attend-il encore l'utilisateur ? Renvoie ce qu'il faut pour l'analyser. */
async function waiting(businessId: string, subject: Subject, subjectId: string) {
  if (subject === 'approval') {
    const approval = await db().approval.findFirst({ where: { id: subjectId, businessId, status: 'pending' } })
    return approval ? { kind: 'approval' as const, approval } : null
  }
  const question = await db().question.findFirst({ where: { id: subjectId, businessId, status: 'open' } })
  return question ? { kind: 'question' as const, question } : null
}

// ───────────── File d'attente par business ─────────────

const queues = new Map<string, Promise<void>>()

function enqueue(businessId: string, job: () => Promise<void>): void {
  const next = (queues.get(businessId) ?? Promise.resolve())
    .then(job)
    .catch(error => console.error('[advice] failed', error))
  queues.set(businessId, next)
  void next.finally(() => {
    if (queues.get(businessId) === next) queues.delete(businessId)
  })
}

async function announce(businessId: string, subject: string, subjectId: string, status: string): Promise<void> {
  await emit('advice.updated', { subject, subjectId, status }, { businessId, actor: 'orchestrator' })
}

/**
 * Demande un avis. Un avis déjà prêt ou en préparation est renvoyé tel quel, sauf
 * `force` (nouvelle analyse demandée par l'utilisateur).
 */
export async function requestAdvice(businessId: string, subject: Subject, subjectId: string, opts: { force?: boolean } = {}) {
  if (!SUBJECTS.includes(subject)) fail('advice.unknownSubject')
  if (!(await waiting(businessId, subject, subjectId))) fail('advice.notWaiting')

  const existing = await db().advice.findUnique({ where: { subject_subjectId: { subject, subjectId } } })
  if (existing && !opts.force && existing.status !== 'failed') return existing

  const reset = { status: 'pending', verdict: '', summary: '', points: [] as never, suggestion: '', sources: [] as never, runId: null, error: '' }
  const advice = await db().advice.upsert({
    where: { subject_subjectId: { subject, subjectId } },
    create: { businessId, subject, subjectId, ...reset },
    update: reset,
  })
  await announce(businessId, subject, subjectId, 'pending')
  enqueue(businessId, () => prepare(advice.id))
  return advice
}

const saveSchema = z.object({
  verdict: z.enum(['approve', 'edit', 'reject', 'answer', 'unknown']),
  summary: z.string().describe('One or two sentences: the recommendation and the main reason.'),
  points: z.array(z.object({
    kind: z.enum(['ok', 'warn', 'tip']).describe('ok = verified strength or fact, warn = risk, error or uncertainty, tip = improvement or way to decide'),
    text: z.string(),
  })).max(6).default([]),
  suggestion: z.string().default('').describe('Improved full version of the content, or the proposed answer. Empty when not useful.'),
  sources: z.array(z.object({ title: z.string().default(''), url: z.string() })).max(8).default([]),
})

function saveTool(adviceId: string): ToolImpl {
  return {
    name: 'advice_save',
    label: 'Save the advice',
    group: 'orchestration',
    level: 'prepare',
    description: 'Saves your advice for the user: verdict, short summary, key points, suggested version or answer, and the sources used. Call it once, at the end.',
    schema: saveSchema,
    async run(input: z.infer<typeof saveSchema>) {
      const sources = input.sources.filter(source => /^https?:\/\//i.test(source.url)).map(source => ({ title: source.title.slice(0, 200), url: source.url.slice(0, 500) }))
      await db().advice.update({
        where: { id: adviceId },
        data: {
          status: 'ready',
          verdict: input.verdict,
          summary: input.summary.slice(0, 1500),
          points: input.points.slice(0, 6).map(point => ({ kind: point.kind, text: point.text.slice(0, 400) })) as never,
          suggestion: input.suggestion.slice(0, 12_000),
          sources: sources as never,
          error: '',
        },
      })
      return 'Advice saved. Conclude with one short sentence.'
    },
  } as unknown as ToolImpl
}

const quote = (value: unknown, max = 6000) => String(value ?? '').slice(0, max)

function approvalTask(approval: { type: string, title: string, summary: string, payload: unknown, checks: unknown }): string {
  const payload = (approval.payload ?? {}) as Record<string, any>
  const checks = (approval.checks as unknown as string[]) ?? []
  return [
    'An item is waiting for the user\'s approval before it leaves the system. Prepare, on their behalf, a short and practical opinion that helps them decide quickly.',
    '- Check it against the business memory (positioning, offer, prices, names, tone, facts). Flag anything inaccurate, risky or inconsistent.',
    '- When it helps the decision, do a little research: the target\'s page or profile, a claim to verify, the habits of the channel. Keep it to a few searches and cite the pages you used.',
    '- Then call advice_save once:',
    '  - verdict: "approve" (ready as is), "edit" (worth improving before approval) or "reject" (should not go out);',
    '  - summary: one or two sentences, the recommendation and its main reason;',
    '  - points: up to 5 short points (ok, warn, tip);',
    '  - suggestion: for "edit", the full improved version, ready to use, in the same language and format as the original; otherwise empty;',
    '  - sources: the pages you used.',
    'Never publish, send or change anything yourself.',
    '',
    '## Item to review',
    `Type: ${approval.type}`,
    payload.channel ? `Channel: ${payload.channel}` : '',
    payload.target ? `Target: ${payload.target}` : '',
    `Title: ${approval.title}`,
    approval.summary ? `Summary: ${approval.summary}` : '',
    checks.length ? `Checks already made by the agent: ${checks.join('; ')}` : '',
    payload.execution?.kind === 'mcp' ? `Will be executed by the connector ${payload.execution.connector} (${payload.execution.tool}).` : '',
    'Content:',
    '"""',
    quote(payload.content) || '(no content)',
    '"""',
  ].filter(line => line !== '').join('\n')
}

function questionTask(question: { topic: string, question: string, why: string }): string {
  return [
    'The user has been asked the question below about their business and has not answered yet. Help them answer quickly: propose an answer they can accept or correct.',
    '- Look first in the business memory, then, when useful, in public sources (the business\'s website and profiles, its market). Cite them.',
    '- Never invent facts about the business. When no reliable answer exists, say what you found and give options or a simple way to decide.',
    '- Then call advice_save once:',
    '  - verdict: "answer" (you propose an answer backed by the memory or sources) or "unknown" (no reliable answer: options or guidance instead);',
    '  - summary: one sentence on what you found;',
    '  - points: up to 4 short points (ok = fact found, warn = uncertainty, tip = how to decide);',
    '  - suggestion: the proposed answer, written in the first person as the user would answer, ready to accept or edit (empty if nothing useful);',
    '  - sources: the pages you used.',
    '',
    '## Question',
    question.question,
    question.why ? `Why it is asked: ${question.why}` : '',
    `Memory section: ${question.topic}`,
  ].filter(line => line !== '').join('\n')
}

async function prepare(adviceId: string): Promise<void> {
  const advice = await db().advice.findUnique({ where: { id: adviceId } })
  if (!advice || advice.status !== 'pending') return
  // Copie de base en cours : on reprend un peu plus tard.
  if (maintenance()) {
    setTimeout(() => enqueue(advice.businessId, () => prepare(adviceId)), 5000)
    return
  }
  const subject = advice.subject as Subject
  const item = await waiting(advice.businessId, subject, advice.subjectId)
  if (!item) {
    // Décidé entre-temps : l'avis n'a plus d'objet.
    await db().advice.delete({ where: { id: adviceId } }).catch(() => null)
    await announce(advice.businessId, subject, advice.subjectId, 'dropped')
    return
  }

  const business = await db().business.findUniqueOrThrow({ where: { id: advice.businessId }, select: { language: true } })
  const result = await runAgent({
    businessId: advice.businessId,
    agentSlug: 'orchestrator',
    purpose: 'orchestrator.advice',
    title: item.kind === 'approval'
      ? tl(business.language, 'advice.runApproval', { title: item.approval.title })
      : tl(business.language, 'advice.runQuestion'),
    task: item.kind === 'approval' ? approvalTask(item.approval) : questionTask(item.question),
    extraTools: [saveTool(adviceId)],
    onlyTools: ['advice_save', 'memory_search', 'memory_read', 'web_search', 'web_fetch'],
    research: true,
    // Tâche ciblée : un modèle intermédiaire suffit et limite le coût.
    tier: 'balanced',
    effort: 'medium',
    maxIterations: 8,
    meta: item.kind === 'approval'
      ? { subject, content: quote((item.approval.payload as Record<string, any>)?.content, 4000), approvalType: item.approval.type, deal: (item.approval.payload as Record<string, any>)?.execution?.kind === 'simulated_deal' }
      : { subject, question: item.question.question, topic: item.question.topic },
  }).catch((error: Error) => ({ status: 'failed' as const, error: error.message, output: '', runId: null }))

  const saved = await db().advice.findUnique({ where: { id: adviceId } })
  if (!saved) return
  if (saved.status === 'ready') {
    await db().advice.update({ where: { id: adviceId }, data: { runId: result.runId } })
  }
  else if (result.status === 'failed') {
    await db().advice.update({ where: { id: adviceId }, data: { status: 'failed', error: String(result.error ?? '').slice(0, 1000), runId: result.runId } })
  }
  else {
    // Le modèle a répondu sans enregistrer : sa réponse tient lieu de résumé.
    await db().advice.update({ where: { id: adviceId }, data: { status: 'ready', summary: result.output.slice(0, 1500), runId: result.runId } })
  }
  await announce(advice.businessId, subject, advice.subjectId, (await db().advice.findUnique({ where: { id: adviceId } }))?.status ?? 'dropped')
}

/** Avis connus pour une liste d'éléments, indexés par `sujet:id`. */
export async function adviceFor(businessId: string, ids: string[]) {
  const rows = ids.length ? await db().advice.findMany({ where: { businessId, subjectId: { in: ids } } }) : []
  return new Map(rows.map(row => [`${row.subject}:${row.subjectId}`, row]))
}

let listening = false

/**
 * Démarrage : une préparation interrompue par l'arrêt du serveur est marquée en
 * échec (l'utilisateur peut la relancer), puis les nouveaux éléments en attente
 * déclenchent un avis si la préparation automatique est activée.
 */
export async function startAdvice(): Promise<void> {
  await db().advice.updateMany({ where: { status: 'pending' }, data: { status: 'failed', error: t('errors.interrupted') } })
  if (listening) return
  listening = true
  onEvent(async (event) => {
    if (!event.businessId) return
    const subject: Subject | null = event.type === 'approval.requested' ? 'approval' : event.type === 'question.asked' ? 'question' : null
    // Point de validation d'une mission : rien ne sort du système, la décision revient à l'utilisateur.
    if (event.payload.type === 'checkpoint') return
    if (!subject || !(await adviceAuto()) || (await budgetBlock(event.businessId))) return
    await requestAdvice(event.businessId, subject, String(event.payload.id ?? '')).catch(() => null)
  })
}
