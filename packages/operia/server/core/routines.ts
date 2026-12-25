import { z } from 'zod'
import { budgetBlock } from './budget'
import { db } from './db'
import { emit, onEvent } from './bus'
import { catalog } from './catalog'
import { collectResults } from './collect'
import { contentLocale, fail, t, uiLocale } from './i18n'
import { approveMission, cancelMission, createMission, fillTemplate, missionContexts, tool, turnTools, workflowPlan, type StepInput } from './orchestrator'
import { seesAll } from './person'
import { REPORT_PERIODS, createReport, type ReportPeriod } from './reports'
import { maintenance } from './transfer'

// Routines : un travail qui revient, décrit une fois.
//
// Une routine enchaîne des étapes (chercher, écrire des emails ou des publications,
// lire les résultats, faire un rapport) à un rythme donné, pour un business, pour tous
// ou pour une sélection. Elle ne remplace pas les missions : les étapes confiées à des
// agents, quand elles se suivent, forment une seule mission, avec ses livrables, ses
// pauses et ses conditions. Les étapes « résultats » et « rapport » sont exécutées par
// Operia lui-même, sans modèle d'IA.
//
// Garanties :
//  - une routine est créée arrêtée : l'activer, c'est accepter qu'elle consomme des tokens ;
//  - ce qui sort du système passe toujours par « Valider et publier » ;
//  - les passages ne s'empilent pas : pas de nouveau départ tant que le précédent attend ;
//  - une occurrence manquée (ordinateur éteint) est rattrapée une seule fois ;
//  - l'avancement est en base : un redémarrage ne perd rien.

export const RHYTHMS = ['manual', 'day', 'week', 'month'] as const
export type Rhythm = (typeof RHYTHMS)[number]
export const WORK_KINDS = ['research', 'prospects', 'email', 'post', 'custom'] as const
export type WorkKind = (typeof WORK_KINDS)[number]

export type RoutineStep =
  | { id: string, type: 'agent', kind: WorkKind, title: string, agent: string, skill: string, task: string, gate: boolean, condition: string }
  | { id: string, type: 'workflow', title: string, workflow: string, params: Record<string, string>, gate: boolean }
  | { id: string, type: 'collect', title: string }
  | { id: string, type: 'report', title: string, period: ReportPeriod }

type StepState = 'todo' | 'running' | 'done' | 'skipped' | 'failed'
/** Étape d'un passage : son état, et ce qu'elle a produit. */
type RunStep = RoutineStep & { state: StepState, note: string, missionId?: string, /** Tâches de la mission qui correspondent à l'étape. */ from?: number, to?: number, reportId?: string }

type RoutineRow = Awaited<ReturnType<ReturnType<typeof db>['routine']['findUniqueOrThrow']>>
type RunRow = Awaited<ReturnType<ReturnType<typeof db>['routineRun']['findUniqueOrThrow']>>

const MAX_STEPS = 12
const LAST_DAY = 31
/** Business servis en même temps par les routines : au-delà, les passages attendent leur tour. */
const MAX_PARALLEL = 2
const ACTIVE = ['queued', 'running', 'waiting']

/** Agent et compétence choisis d'office pour chaque type de travail, par ordre de préférence. */
const PRESETS: Record<WorkKind, [agent: string, skill: string][]> = {
  research: [['market-analyst', 'competitor-analysis'], ['account-analyst', 'account-research'], ['lead-researcher', '']],
  prospects: [['lead-researcher', 'prospect-research'], ['account-analyst', 'account-research']],
  email: [['prospecting-agent', 'outreach-email'], ['account-analyst', 'outreach-email']],
  post: [['social-media-manager', 'linkedin-post'], ['content-strategist', 'linkedin-post']],
  custom: [['planner', ''], ['product-strategist', ''], ['content-strategist', '']],
}

const isWork = (step: RoutineStep) => step.type === 'agent' || step.type === 'workflow'
const stepsOf = (row: { steps: unknown }) => row.steps as RoutineStep[]
const runSteps = (row: { steps: unknown }) => row.steps as RunStep[]
const targetsOf = (row: { targets: unknown }) => (Array.isArray(row.targets) ? row.targets as string[] : [])

// ───────────── Rythme ─────────────

/** Jour d'un mois donné : 31 désigne le dernier jour. */
const monthDay = (year: number, month: number, day: number, hour: number) => {
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, day >= LAST_DAY ? last : Math.min(day, last), hour)
}

/** Occurrences qui encadrent un instant : la dernière passée et la prochaine (heure de la machine). */
export function occurrences(routine: { every: string, day: number, hour: number }, now = new Date()): { last: Date, next: Date } | null {
  const { every, day, hour } = routine
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  if (every === 'day') {
    const today = new Date(y, m, d, hour)
    return today <= now ? { last: today, next: new Date(y, m, d + 1, hour) } : { last: new Date(y, m, d - 1, hour), next: today }
  }
  if (every === 'week') {
    const shift = day - (now.getDay() || 7)
    const here = new Date(y, m, d + shift, hour)
    return here <= now ? { last: here, next: new Date(y, m, d + shift + 7, hour) } : { last: new Date(y, m, d + shift - 7, hour), next: here }
  }
  if (every === 'month') {
    const here = monthDay(y, m, day, hour)
    return here <= now ? { last: here, next: monthDay(y, m + 1, day, hour) } : { last: monthDay(y, m - 1, day, hour), next: here }
  }
  return null
}

// ───────────── Définition ─────────────

const str = (value: unknown, max: number) => String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max)

function cleanStep(input: any, index: number, all: any[]): RoutineStep {
  const id = str(input?.id, 40) || crypto.randomUUID()
  const title = str(input?.title, 160)
  // Pause et condition portent sur le travail d'agents qui précède : sans lui, elles n'ont pas de sens.
  const follows = ['agent', 'workflow'].includes(all[index - 1]?.type)
  const gate = follows && Boolean(input?.gate)
  switch (input?.type) {
    case 'agent': {
      const kind: WorkKind = WORK_KINDS.includes(input.kind) ? input.kind : 'custom'
      const task = str(input.task, 4000)
      if (!task) fail('routines.taskRequired', { n: index + 1 })
      return { id, type: 'agent', kind, title: title || t(`routines.steps.${kind}`), agent: str(input.agent, 80), skill: str(input.skill, 80), task, gate, condition: follows ? str(input.condition, 500) : '' }
    }
    case 'workflow': {
      const workflow = str(input.workflow, 80)
      if (!workflow) fail('routines.workflowRequired', { n: index + 1 })
      const params = Object.fromEntries(Object.entries(input.params ?? {}).slice(0, 20).map(([key, value]) => [key, str(value, 1000)]))
      return { id, type: 'workflow', title: title || t('routines.steps.workflow'), workflow, params, gate }
    }
    case 'collect': return { id, type: 'collect', title: title || t('routines.steps.collect') }
    case 'report': return { id, type: 'report', title: title || t('routines.steps.report'), period: REPORT_PERIODS.includes(input.period) && input.period !== 'custom' ? input.period : 'month' }
  }
  return fail('routines.unknownStep', { n: index + 1 })
}

/** Vérifie et nettoie une définition ; les champs absents gardent leur valeur (modification partielle). */
async function clean(input: Record<string, any>, businessId: string) {
  const data: Record<string, any> = {}
  if ('name' in input) {
    data.name = str(input.name, 120)
    if (!data.name) fail('routines.nameRequired')
  }
  if ('description' in input) data.description = str(input.description, 500)
  if ('steps' in input) {
    const steps = Array.isArray(input.steps) ? input.steps : []
    if (!steps.length) fail('routines.stepsRequired')
    if (steps.length > MAX_STEPS) fail('routines.tooManySteps', { n: MAX_STEPS })
    data.steps = steps.map(cleanStep)
  }
  if ('every' in input) {
    if (!RHYTHMS.includes(input.every)) fail('routines.invalidRhythm')
    data.every = input.every
    const day = Math.round(Number(input.day ?? 1))
    data.day = input.every === 'week' ? Math.min(7, Math.max(1, day || 1)) : input.every === 'month' ? (day >= 29 ? LAST_DAY : Math.max(1, day || 1)) : 1
    data.hour = Math.min(23, Math.max(0, Math.round(Number(input.hour ?? 8)) || 0))
  }
  if ('scope' in input) {
    // Un business ; tous les business actifs ; ou une sélection. Au-delà d'un business, il faut
    // avoir accès à tous : la routine sert aussi à ceux que cette personne ne voit pas.
    if (input.scope !== 'business' && !seesAll()) fail('routines.allRequired')
    if (input.scope === 'business') Object.assign(data, { businessId, targets: [] })
    else if (input.scope === 'all') Object.assign(data, { businessId: null, targets: [] })
    else {
      const known = await db().business.findMany({ where: { id: { in: Array.isArray(input.targets) ? input.targets.map(String) : [] } }, select: { id: true } })
      if (!known.length) fail('routines.targetsRequired')
      Object.assign(data, { businessId: null, targets: known.map(b => b.id) })
    }
  }
  return data
}

export async function createRoutine(businessId: string, input: Record<string, any>, origin: 'user' | 'template' | 'orchestrator' = 'user') {
  const data = await clean({ scope: 'business', every: 'manual', ...input, name: input.name ?? '', steps: input.steps ?? [] }, businessId)
  const row = await db().routine.create({ data: { ...data, origin } as never })
  await emit('routine.created', { id: row.id, name: row.name }, { businessId, actor: origin === 'orchestrator' ? 'orchestrator' : 'user' })
  return row
}

export async function updateRoutine(id: string, businessId: string, input: Record<string, any>) {
  const current = await db().routine.findUniqueOrThrow({ where: { id } })
  const data = await clean(input, current.businessId ?? businessId)
  if (typeof input.enabled === 'boolean') data.enabled = input.enabled && (data.every ?? current.every) !== 'manual'
  if (data.every === 'manual') data.enabled = false
  // Nouveau départ : une occurrence antérieure à l'activation ou au nouveau rythme n'est pas rattrapée.
  const rescheduled = ['every', 'day', 'hour'].some(key => key in data && data[key] !== (current as Record<string, any>)[key])
  if (data.enabled ?? current.enabled) {
    if (!current.enabled || rescheduled) data.enabledAt = new Date()
  }
  const row = await db().routine.update({ where: { id }, data })
  await emit('routine.updated', { id, name: row.name, enabled: row.enabled }, { businessId: row.businessId ?? businessId, actor: 'user' })
  return row
}

export async function deleteRoutine(id: string, businessId: string) {
  for (const run of await db().routineRun.findMany({ where: { routineId: id, status: { in: ACTIVE } } })) await cancelRun(run.id)
  const row = await db().routine.delete({ where: { id } })
  await emit('routine.deleted', { id, name: row.name }, { businessId: row.businessId ?? businessId, actor: 'user' })
}

/** Business servis par une routine : le sien, ou les business actifs choisis. */
async function targetBusinesses(routine: RoutineRow) {
  const targets = targetsOf(routine)
  return db().business.findMany({
    where: routine.businessId ? { id: routine.businessId } : { status: 'active', ...(targets.length ? { id: { in: targets } } : {}) },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, status: true },
  })
}

// ───────────── Lancement ─────────────

async function enqueueRun(routine: RoutineRow, businessId: string, trigger: 'manual' | 'schedule'): Promise<boolean> {
  if (await db().routineRun.count({ where: { routineId: routine.id, businessId, status: { in: ACTIVE } } })) return false
  const steps: RunStep[] = stepsOf(routine).map(step => ({ ...step, state: 'todo', note: '' }))
  await db().routineRun.create({ data: { routineId: routine.id, businessId, trigger, steps: steps as never } })
  await db().routine.update({ where: { id: routine.id }, data: { lastRunAt: new Date() } })
  return true
}

/** « Lancer maintenant » : pour tous les business de la routine. */
export async function runRoutine(id: string): Promise<{ started: number, busy: number }> {
  const routine = await db().routine.findUniqueOrThrow({ where: { id } })
  const businesses = await targetBusinesses(routine)
  if (!businesses.length) fail('routines.noTarget')
  let started = 0
  for (const business of businesses) if (await enqueueRun(routine, business.id, 'manual')) started++
  if (!started) fail('routines.alreadyRunning')
  await pump()
  return { started, busy: businesses.length - started }
}

/** Lance les routines dont une occurrence est passée depuis leur dernier passage. */
export async function checkRoutines(now = new Date()): Promise<number> {
  if (maintenance()) return 0
  let started = 0
  for (const routine of await db().routine.findMany({ where: { enabled: true, every: { not: 'manual' } } })) {
    const due = occurrences(routine, now)?.last
    if (!due) continue
    for (const business of await targetBusinesses(routine)) {
      if (business.status !== 'active') continue
      const last = await db().routineRun.findFirst({ where: { routineId: routine.id, businessId: business.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
      const reference = Math.max(routine.enabledAt?.getTime() ?? routine.createdAt.getTime(), last?.createdAt.getTime() ?? 0)
      if (due.getTime() > reference && await enqueueRun(routine, business.id, 'schedule')) started++
    }
  }
  await pump()
  return started
}

let pumping: Promise<void> = Promise.resolve()

/** Fait démarrer les passages en attente : un à la fois par business, deux business en même temps. */
function pump(): Promise<void> {
  pumping = pumping.then(async () => {
    if (maintenance()) return
    const busy = new Set((await db().routineRun.findMany({ where: { status: 'running' }, select: { businessId: true } })).map(run => run.businessId))
    for (const run of await db().routineRun.findMany({ where: { status: 'queued' }, orderBy: { createdAt: 'asc' }, include: { routine: { select: { name: true } } } })) {
      if (busy.size >= MAX_PARALLEL) break
      if (busy.has(run.businessId)) continue
      busy.add(run.businessId)
      await db().routineRun.update({ where: { id: run.id }, data: { status: 'running', startedAt: new Date() } })
      await emit('routine.started', { id: run.routineId, runId: run.id, name: run.routine.name, trigger: run.trigger }, { businessId: run.businessId })
      void advance(run.id)
    }
  }).catch(error => console.error('[routines] file', error))
  return pumping
}

// ───────────── Déroulement ─────────────

const jobs = new Map<string, Promise<void>>()

/** Un seul traitement à la fois par passage : les événements d'une mission peuvent se suivre de très près. */
function exclusive(runId: string, job: () => Promise<void>): Promise<void> {
  const next = (jobs.get(runId) ?? Promise.resolve()).then(job).catch(async (error) => {
    console.error('[routines] passage', runId, error)
    await db().routineRun.updateMany({ where: { id: runId, status: { in: ACTIVE } }, data: { status: 'failed', error: error?.message ?? String(error), finishedAt: new Date() } }).catch(() => null)
    await emit('routine.updated', {}, {})
    void pump()
  }).finally(() => {
    if (jobs.get(runId) === next) jobs.delete(runId)
  })
  jobs.set(runId, next)
  return next
}

const save = (runId: string, steps: RunStep[], data: Record<string, any> = {}) => db().routineRun.update({ where: { id: runId }, data: { ...data, steps: steps as never } })

function advance(runId: string): Promise<void> {
  return exclusive(runId, async () => {
    for (;;) {
      const run = await db().routineRun.findUnique({ where: { id: runId }, include: { routine: true, business: { select: { id: true, name: true, language: true } } } })
      if (!run || run.status !== 'running') return
      const steps = runSteps(run)
      const index = steps.findIndex(step => step.state === 'todo')
      const step = steps[index]
      if (!step) return finish(run, steps)
      if (step.type === 'collect') await collectStep(step, run.businessId)
      else if (step.type === 'report') await reportStep(step, run.businessId)
      else if (await launchWork(run, steps, index)) return
      await save(run.id, steps)
      await emit('routine.progress', { id: run.routineId, runId }, { businessId: run.businessId })
    }
  })
}

const settleStep = (step: RunStep, state: StepState, note = '') => Object.assign(step, { state, note: note.slice(0, 600) })

async function collectStep(step: RunStep, businessId: string): Promise<void> {
  const report = await collectResults(businessId).catch((error: any) => ({ status: 'failed' as const, recorded: 0, error: error?.message ?? String(error) }))
  if (report.status === 'done') settleStep(step, 'done', t('routines.notes.collected', { n: report.recorded }))
  else if (report.status === 'nothing') settleStep(step, 'done', t('routines.notes.nothingToCollect'))
  // Sans connecteur, ou lecture impossible : la routine continue, les chiffres seront saisis à la main.
  else settleStep(step, 'skipped', report.status === 'no-source' ? t('routines.notes.noSource') : report.status === 'busy' ? t('routines.notes.collectBusy') : report.error ?? '')
}

async function reportStep(step: RunStep, businessId: string): Promise<void> {
  if (step.type !== 'report') return
  try {
    const report = await createReport(businessId, { period: step.period }, 'routine')
    step.reportId = report.id
    settleStep(step, 'done', report.title)
  }
  catch (error: any) {
    settleStep(step, 'failed', error?.message ?? String(error))
  }
}

/** Agent prévu, sinon le premier agent actif capable de ce travail. */
function pickAgent(step: Extract<RoutineStep, { type: 'agent' }>, agents: Set<string>): { agent: string, skill: string } | null {
  if (step.agent && agents.has(step.agent)) return { agent: step.agent, skill: step.skill }
  const preset = PRESETS[step.kind].find(([agent]) => agents.has(agent))
  return preset ? { agent: preset[0], skill: step.skill || preset[1] } : null
}

/**
 * Regroupe les étapes d'agents qui se suivent en une seule mission et la lance.
 * Renvoie faux si rien n'a pu être lancé (étapes ignorées, avec leur raison).
 */
async function launchWork(run: RunRow & { routine: RoutineRow, business: { id: string, name: string, language: string } }, steps: RunStep[], index: number): Promise<boolean> {
  let end = index
  while (steps[end] && isWork(steps[end]!) && steps[end]!.state === 'todo') end++
  const group = steps.slice(index, end)
  const skipAll = (note: string) => {
    for (const step of group) settleStep(step, 'skipped', note)
    return false
  }
  if (steps.slice(0, index).some(step => isWork(step) && step.state === 'failed')) return skipAll(t('routines.notes.afterFailure'))
  const block = await budgetBlock(run.businessId)
  if (block) return skipAll(block)

  const intl = ({ fr: 'fr-FR', ar: 'ar-u-nu-latn' } as Record<string, string>)[contentLocale(run.business.language)] ?? 'en-US'
  const now = new Date()
  const values = {
    business: run.business.name,
    date: now.toLocaleDateString(intl, { day: 'numeric', month: 'long', year: 'numeric' }),
    month: now.toLocaleDateString(intl, { month: 'long', year: 'numeric' }),
  }
  const agents = new Set((await db().agent.findMany({ where: { businessId: run.businessId, enabled: true, slug: { not: 'orchestrator' } }, select: { slug: true } })).map(agent => agent.slug))
  const plan: StepInput[] = []
  for (const step of group) {
    const from = plan.length
    if (step.type === 'agent') {
      const choice = pickAgent(step, agents)
      if (!choice) {
        settleStep(step, 'skipped', t('routines.notes.noAgent'))
        continue
      }
      plan.push({ title: fillTemplate(step.title, values), ...choice, task: fillTemplate(step.task, values), gate: step.gate, condition: fillTemplate(step.condition, values) })
    }
    else if (step.type === 'workflow') {
      try {
        const params = Object.fromEntries(Object.entries(step.params).map(([key, value]) => [key, fillTemplate(value, values)]))
        const { steps: inner } = await workflowPlan(run.businessId, step.workflow, params)
        plan.push(...inner.map((item, i) => (i === 0 ? { ...item, gate: step.gate } : item)))
      }
      catch (error: any) {
        settleStep(step, 'skipped', error?.message ?? String(error))
        continue
      }
    }
    Object.assign(step, { state: 'running', from, to: plan.length })
  }
  if (!plan.length) return false

  const mission = await createMission(run.businessId, {
    title: run.routine.name,
    objective: fillTemplate(run.routine.description, values) || group.map(step => step.title).join(' → '),
    rationale: t('routines.rationale', { name: run.routine.name }),
    steps: plan,
  }, { conversationId: await conversationFor(run) })
  for (const step of group) if (step.state === 'running') step.missionId = mission.id
  // La mission est rattachée avant de démarrer : sa fin ne peut pas passer inaperçue.
  await save(run.id, steps, { missionId: mission.id })
  await approveMission(mission.id)
  return true
}

/** Chaque routine garde sa propre conversation dans un business : ses résultats s'y suivent. */
async function conversationFor(run: RunRow & { routine: RoutineRow }): Promise<string> {
  const past = await db().routineRun.findFirst({ where: { routineId: run.routineId, businessId: run.businessId, missionId: { not: null }, id: { not: run.id } }, orderBy: { createdAt: 'desc' }, select: { missionId: true } })
  const mission = past?.missionId ? await db().mission.findUnique({ where: { id: past.missionId }, select: { conversationId: true } }) : null
  const existing = mission?.conversationId ? await db().conversation.findUnique({ where: { id: mission.conversationId }, select: { id: true } }) : null
  return existing?.id ?? (await db().conversation.create({ data: { businessId: run.businessId, title: run.routine.name.slice(0, 80) } })).id
}

async function finish(run: RunRow & { routine: { name: string } }, steps: RunStep[]): Promise<void> {
  const failed = steps.find(step => step.state === 'failed')
  const status = failed ? 'failed' : 'done'
  // Arrêté entre-temps par l'utilisateur : son choix l'emporte.
  const { count } = await db().routineRun.updateMany({ where: { id: run.id, status: 'running' }, data: { status, steps: steps as never, error: failed?.note ?? '', finishedAt: new Date() } })
  if (!count) return
  await emit(failed ? 'routine.failed' : 'routine.completed', { id: run.routineId, runId: run.id, name: run.routine.name, error: failed?.note ?? '' }, { businessId: run.businessId })
  void pump()
}

/** Reporte sur les étapes de la routine ce que la mission a donné. */
async function settleMission(steps: RunStep[], missionId: string): Promise<void> {
  const tasks = await db().task.findMany({ where: { missionId }, orderBy: { order: 'asc' }, select: { status: true, output: true } })
  for (const step of steps.filter(item => item.missionId === missionId)) {
    const own = tasks.slice(step.from ?? 0, step.to ?? 0)
    const failed = own.find(task => task.status === 'failed')
    if (failed) settleStep(step, 'failed', failed.output)
    else if (own.some(task => task.status === 'done')) settleStep(step, 'done')
    else settleStep(step, 'skipped', own.find(task => task.status === 'skipped')?.output ?? t('routines.notes.notReached'))
  }
}

const MISSION_EVENTS = new Set(['mission.started', 'mission.waiting', 'mission.paused', 'mission.completed', 'mission.failed', 'mission.cancelled'])

/**
 * Met le passage au niveau de sa mission. C'est l'état de la mission en base qui compte,
 * pas l'événement : deux événements très proches peuvent être traités dans le désordre.
 */
async function syncMission(missionId: string): Promise<void> {
  const found = missionId ? await db().routineRun.findFirst({ where: { missionId }, select: { id: true } }) : null
  if (!found) return
  await exclusive(found.id, async () => {
    const [run, mission] = await Promise.all([db().routineRun.findUnique({ where: { id: found.id } }), db().mission.findUnique({ where: { id: missionId }, select: { status: true } })])
    if (!run || !mission || run.status === 'cancelled' || mission.status === 'proposed') return
    const steps = runSteps(run)
    const own = steps.filter(step => step.missionId === missionId)
    if (mission.status === 'waiting') {
      await save(run.id, steps, { status: 'waiting' })
    }
    else if (mission.status === 'running' || mission.status === 'approved') {
      // Reprise après une pause, ou mission en échec relancée par l'utilisateur.
      if (run.status === 'running') return
      for (const step of own) settleStep(step, 'running')
      await save(run.id, steps, { status: 'running', error: '', finishedAt: null })
    }
    else if (mission.status === 'cancelled') {
      for (const step of steps) if (step.state === 'todo' || step.state === 'running') settleStep(step, 'skipped', t('routines.notes.cancelled'))
      await save(run.id, steps, { status: 'cancelled', finishedAt: new Date() })
    }
    else {
      const open = own.some(step => step.state === 'running' || (mission.status === 'done' && step.state === 'failed'))
      if (!open) return
      await settleMission(steps, missionId)
      await save(run.id, steps, { status: 'running' })
      void advance(run.id)
    }
    await emit('routine.progress', { id: run.routineId, runId: run.id }, { businessId: run.businessId })
  })
  void pump()
}

export async function cancelRun(runId: string): Promise<void> {
  const { status } = await db().routineRun.findUniqueOrThrow({ where: { id: runId }, select: { status: true } })
  if (!ACTIVE.includes(status)) return
  // L'arrêt est noté tout de suite : aucune étape de plus ne démarre. Le reste se range
  // après le traitement en cours, qui vient peut-être de lancer une mission.
  await db().routineRun.update({ where: { id: runId }, data: { status: 'cancelled', finishedAt: new Date() } })
  await exclusive(runId, async () => {
    const run = await db().routineRun.findUnique({ where: { id: runId } })
    if (!run) return
    const steps = runSteps(run)
    const missionId = steps.find(step => step.state === 'running')?.missionId
    for (const step of steps) if (step.state === 'todo' || step.state === 'running') settleStep(step, 'skipped', t('routines.notes.cancelled'))
    await save(runId, steps, { status: 'cancelled', finishedAt: new Date() })
    if (missionId) await cancelMission(missionId).catch(() => null)
    await emit('routine.progress', { id: run.routineId, runId }, { businessId: run.businessId, actor: 'user' })
  })
  void pump()
}

// ───────────── Ce que l'agent sait des passages précédents ─────────────

const EVERY_EN: Record<string, string> = { manual: 'on demand', day: 'every day', week: 'every week', month: 'every month' }

/** Sans ce rappel, une routine de contenu réécrirait chaque semaine la même publication. */
async function routineContext(missionId: string): Promise<string> {
  const run = await db().routineRun.findFirst({ where: { missionId }, include: { routine: true } })
  if (!run) return ''
  const past = await db().routineRun.findMany({ where: { routineId: run.routineId, businessId: run.businessId, id: { not: run.id }, missionId: { not: null }, status: { in: ['done', 'failed'] } }, orderBy: { createdAt: 'desc' }, take: 4, select: { missionId: true, createdAt: true } })
  const missions = past.map(item => item.missionId!)
  const [tasks, approvals] = await Promise.all([
    db().task.findMany({ where: { missionId: { in: missions }, status: 'done' }, orderBy: { order: 'asc' }, select: { missionId: true, title: true, output: true } }),
    db().approval.findMany({ where: { missionId: { in: missions }, type: { in: ['publication', 'email'] } }, select: { missionId: true, type: true, title: true, status: true } }),
  ])
  const history = past.map(item => [
    `### Run of ${item.createdAt.toISOString().slice(0, 10)}`,
    ...tasks.filter(task => task.missionId === item.missionId).map(task => `- ${task.title}: ${task.output.replace(/\s+/g, ' ').slice(0, 300)}`),
    ...approvals.filter(approval => approval.missionId === item.missionId).map(approval => `- Submitted ${approval.type}: "${approval.title}" (${approval.status})`),
  ].join('\n')).join('\n')
  return [
    `## Recurring routine\nThis mission is one run of the routine "${run.routine.name}", which runs ${EVERY_EN[run.routine.every] ?? 'regularly'}.`,
    'Each email or publication is submitted for approval on its own with submit_for_approval: nothing is sent or published without the user.',
    history && `Previous runs, most recent first. Do not repeat them: bring new angles, new names and new facts, and build on what worked.\n${history}`.slice(0, 5000),
  ].filter(Boolean).join('\n')
}

// ───────────── Modèles prêts à l'emploi ─────────────

export interface CatalogRoutine {
  id: string
  name: string
  description: string
  scope: 'business' | 'all'
  every: Rhythm
  day: number
  hour: number
  steps: Record<string, any>[]
}

// ───────────── Vues ─────────────

const runInclude = { routine: { select: { name: true } }, business: { select: { name: true } } } as const

/**
 * État affiché d'une étape. Tant que la mission travaille, il se lit dans ses tâches :
 * l'enregistrement du passage n'est mis à jour qu'à la fin de la mission.
 */
function shownState(step: RunStep, tasks: { missionId: string | null, status: string }[]): StepState | 'waiting' {
  if (step.state !== 'running' || !step.missionId) return step.state
  const own = tasks.filter(task => task.missionId === step.missionId).slice(step.from ?? 0, step.to ?? 0).map(task => task.status)
  if (own.includes('waiting')) return 'waiting'
  if (own.length && own.every(status => ['done', 'skipped'].includes(status))) return own.includes('done') ? 'done' : 'skipped'
  return own.length && own.every(status => status === 'todo') ? 'todo' : 'running'
}

async function runViews(rows: (RunRow & { routine: { name: string }, business: { name: string } })[]) {
  const missions = [...new Set(rows.flatMap(row => runSteps(row).map(step => step.missionId)).filter((id): id is string => Boolean(id)))]
  const open = [...new Set(rows.flatMap(row => runSteps(row).filter(step => step.state === 'running').map(step => step.missionId)).filter((id): id is string => Boolean(id)))]
  const tasks = open.length ? await db().task.findMany({ where: { missionId: { in: open } }, orderBy: { order: 'asc' }, select: { missionId: true, status: true } }) : []
  const [costs, pending, conversations] = missions.length
    ? await Promise.all([
        db().run.groupBy({ by: ['missionId'], where: { missionId: { in: missions } }, _sum: { cost: true } }),
        db().approval.groupBy({ by: ['missionId'], where: { missionId: { in: missions }, status: 'pending' }, _count: true }),
        db().mission.findMany({ where: { id: { in: missions } }, select: { id: true, conversationId: true } }),
      ])
    : [[], [], []]
  return rows.map((row) => {
    const own = new Set(runSteps(row).map(step => step.missionId).filter(Boolean))
    return {
      id: row.id,
      routineId: row.routineId,
      name: row.routine.name,
      businessId: row.businessId,
      business: row.business.name,
      trigger: row.trigger,
      status: row.status,
      error: row.error,
      steps: runSteps(row).map(step => ({ id: step.id, type: step.type, kind: step.type === 'agent' ? step.kind : '', title: step.title, state: shownState(step, tasks), note: step.note, missionId: step.missionId, reportId: step.reportId })),
      cost: costs.filter(item => own.has(item.missionId!)).reduce((sum, item) => sum + (item._sum.cost ?? 0), 0),
      pending: pending.filter(item => own.has(item.missionId!)).reduce((sum, item) => sum + item._count, 0),
      conversationId: conversations.find(item => own.has(item.id))?.conversationId ?? null,
      createdAt: row.createdAt,
      finishedAt: row.finishedAt,
    }
  })
}

async function routineView(routine: RoutineRow) {
  const [businesses, runs] = await Promise.all([
    targetBusinesses(routine),
    db().routineRun.findMany({ where: { routineId: routine.id }, orderBy: { createdAt: 'desc' }, take: 12, include: runInclude }),
  ])
  const views = await runViews(runs)
  const finished = views.filter(run => run.status === 'done')
  return {
    id: routine.id,
    name: routine.name,
    description: routine.description,
    steps: stepsOf(routine),
    scope: routine.businessId ? 'business' as const : targetsOf(routine).length ? 'selection' as const : 'all' as const,
    targets: targetsOf(routine),
    businesses,
    every: routine.every as Rhythm,
    day: routine.day,
    hour: routine.hour,
    enabled: routine.enabled,
    next: routine.enabled ? occurrences(routine)?.next ?? null : null,
    lastRunAt: routine.lastRunAt,
    origin: routine.origin,
    active: views.filter(run => ACTIVE.includes(run.status)).length,
    /** Coût moyen d'un passage pour un business, d'après les derniers terminés. */
    averageCost: finished.length ? finished.reduce((sum, run) => sum + run.cost, 0) / finished.length : null,
    runs: views,
  }
}

/** Routines visibles depuis un business : les siennes, puis les globales. */
export async function listRoutines(businessId: string) {
  const [rows, templates, recent] = await Promise.all([
    db().routine.findMany({ where: { OR: [{ businessId }, ...(seesAll() ? [{ businessId: null }] : [])] }, orderBy: { createdAt: 'asc' } }),
    catalog(uiLocale()),
    db().routineRun.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 15, include: runInclude }),
  ])
  const items = await Promise.all(rows.map(async row => (({ runs, ...view }) => ({ ...view, last: runs[0] ?? null }))(await routineView(row))))
  return { items, templates: templates.routines, runs: await runViews(recent) }
}

export const getRoutine = async (id: string) => routineView(await db().routine.findUniqueOrThrow({ where: { id } }))

// ───────────── Demande en langage naturel ─────────────

function routineProposeTool() {
  return tool({
    name: 'routine_propose',
    label: 'Propose a routine',
    group: 'orchestration',
    level: 'prepare',
    description: 'Creates a recurring routine when the user asks for work that comes back regularly ("every Monday…", "each month…"). It is saved switched off: the user reviews it and turns it on in Automations. For one-off work, propose a mission instead.',
    schema: z.object({
      name: z.string().describe('Short name in the working language of the business'),
      description: z.string().default('').describe('What the routine is for, one sentence'),
      every: z.enum(['manual', 'day', 'week', 'month']),
      day: z.number().int().optional().describe('Week: 1 (Monday) to 7 (Sunday). Month: 1 to 28, or 31 for the last day'),
      hour: z.number().int().min(0).max(23).default(8),
      all_businesses: z.boolean().default(false).describe('True only when the user asks for every business or client'),
      steps: z.array(z.object({
        type: z.enum(['research', 'prospects', 'email', 'post', 'custom', 'collect_results', 'report']).describe('collect_results reads the results of past posts and emails; report builds the activity report. Neither uses an agent.'),
        title: z.string(),
        task: z.string().default('').describe('Precise, self-contained instruction for the agent (not needed for collect_results and report)'),
        agent: z.string().optional().describe('Identifier of an agent of the team; leave empty to let Operia choose'),
        gate: z.boolean().optional().describe('Pause before this step until the user has reviewed the previous results'),
        condition: z.string().optional().describe('Run this step only if this condition about the previous results holds'),
        period: z.enum(['month', 'last_month', 'week', 'quarter']).optional().describe('Period covered by a report'),
      })).min(1).max(MAX_STEPS),
    }),
    async run(input, ctx) {
      const steps = input.steps.map(({ type, ...step }) => (type === 'collect_results' ? { ...step, type: 'collect' } : type === 'report' ? { ...step, type: 'report' } : { ...step, type: 'agent', kind: type }))
      const routine = await createRoutine(ctx.business.id, { name: input.name, description: input.description, every: input.every, day: input.day, hour: input.hour, scope: input.all_businesses ? 'all' : 'business', steps }, 'orchestrator')
      ctx.effects.push({ type: 'routine', id: routine.id, label: t('effects.routine', { name: routine.name }) })
      return `Routine saved, switched off. End your turn with a short message: summarise its steps and rhythm in plain words (no step type or parameter name), and tell the user to review it and turn it on with this Markdown link: [${routine.name}](/routines/${routine.id}).`
    },
  })
}

// ───────────── Démarrage ─────────────

let started = false

/** Reprise après un arrêt : les missions interrompues ont été marquées en échec au démarrage (voir boot.ts). */
async function resume(): Promise<void> {
  for (const run of await db().routineRun.findMany({ where: { status: { in: ['running', 'waiting'] } } })) {
    if (run.missionId && runSteps(run).some(step => step.state === 'running')) await syncMission(run.missionId)
    else void advance(run.id)
  }
  await pump()
}

/** Filet de sécurité : un événement manqué ne doit pas laisser un passage « en cours » pour toujours. */
async function follow(): Promise<void> {
  if (maintenance()) return
  for (const run of await db().routineRun.findMany({ where: { status: 'running', missionId: { not: null } }, select: { missionId: true } })) await syncMission(run.missionId!)
}

export async function startRoutines(): Promise<void> {
  if (started) return
  started = true
  missionContexts.push(routineContext)
  turnTools.push(routineProposeTool)
  onEvent(async (event) => {
    if (MISSION_EVENTS.has(event.type)) await syncMission(String(event.payload.id ?? ''))
    // En simulation, le temps vient d'avancer : une occurrence a pu passer.
    else if (event.type === 'simulation.advanced') await checkRoutines()
  })
  await resume()
  setInterval(() => follow().then(() => checkRoutines()).catch(error => console.error('[routines] planificateur', error)), 60_000).unref()
}
