import { db } from './db'
import { emit } from './bus'
import { catalog } from './catalog'
import { fail, tl } from './i18n'
import { stableJson } from './text'

// Workflows : plans de mission types, lancés à la main, par l'orchestrateur ou par
// une automatisation. Ceux du catalogue sont fournis dans la langue de travail du
// business ; l'éditeur visuel permet d'en créer, de les modifier (une version propre
// au business, avec le même identifiant pour que les automatisations continuent de
// fonctionner), de les dupliquer, de les masquer et de revenir à la version du catalogue.
//
// Contrôle de l'exécution : une étape peut attendre la validation de l'utilisateur
// avant de démarrer (`gate`), et ne s'exécuter que sous condition (`when`) :
//  - selon un paramètre, décidé au lancement (l'étape est retirée du plan sinon) ;
//  - selon le résultat des étapes précédentes, jugé par l'orchestrateur juste avant l'étape.

export interface WorkflowParam { key: string, label: string, required?: boolean }
export type ConditionOp = 'filled' | 'empty' | 'equals'
export type StepCondition =
  | { type: 'param', param: string, op: ConditionOp, value?: string }
  | { type: 'result', text: string }
export interface WorkflowStep {
  title: string
  agent: string
  skill?: string
  task: string
  expected?: string
  why?: string
  /** Attendre la validation de l'utilisateur avant de lancer l'étape (jamais sur la première). */
  gate?: boolean
  /** Étape exécutée seulement si la condition est remplie. */
  when?: StepCondition
}
export interface WorkflowDef {
  id: string
  title: string
  description: string
  objective: string
  params: WorkflowParam[]
  steps: WorkflowStep[]
  deliverables: string[]
}
export type WorkflowOrigin = 'catalog' | 'modified' | 'custom'
export interface WorkflowView extends WorkflowDef {
  origin: WorkflowOrigin
  basedOn: string
  enabled: boolean
  /** Au moins un agent des étapes est actif. */
  available: boolean
  /** Agents des étapes absents ou désactivés. */
  missing: string[]
  /** Automatisations qui proposent ce workflow. */
  hooks: number
  updatedAt: Date | null
}

export interface Issue {
  level: 'error' | 'warning' | 'info'
  code: string
  step?: number
  params?: Record<string, unknown>
}

const MAX_STEPS = 12
const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g
const KEY = /^[a-z][a-z0-9_]{0,30}$/

const languageOf = async (businessId: string) => (await db().business.findUniqueOrThrow({ where: { id: businessId }, select: { language: true } })).language

const str = (value: unknown, max: number) => String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max)
const OPS: ConditionOp[] = ['filled', 'empty', 'equals']

/** Condition saisie : forme reconnue, textes nettoyés ; absente si le type est inconnu. */
function condition(input: any): StepCondition | undefined {
  if (!input || typeof input !== 'object') return undefined
  if (input.type === 'param') {
    const op: ConditionOp = OPS.includes(input.op) ? input.op : 'filled'
    return { type: 'param', param: str(input.param, 31).toLowerCase(), op, ...(op === 'equals' ? { value: str(input.value, 200) } : {}) }
  }
  if (input.type === 'result') return { type: 'result', text: str(input.text, 500) }
  return undefined
}

/** Condition sur un paramètre, évaluée avec les valeurs saisies au lancement. */
export function paramConditionMet(when: Extract<StepCondition, { type: 'param' }>, params: Record<string, string>): boolean {
  const value = String(params[when.param] ?? '').trim()
  if (when.op === 'filled') return Boolean(value)
  if (when.op === 'empty') return !value
  return value.toLocaleLowerCase() === String(when.value ?? '').trim().toLocaleLowerCase()
}

/** Valeurs saisies : textes nettoyés, clés de paramètres en minuscules, lignes vides retirées. */
export function normalize(input: Record<string, any>): Omit<WorkflowDef, 'id'> {
  const params = (Array.isArray(input.params) ? input.params : []).map((p: any) => ({
    key: str(p?.key, 31).toLowerCase(),
    label: str(p?.label, 120),
    required: Boolean(p?.required),
  }))
  const steps = (Array.isArray(input.steps) ? input.steps : []).map((s: any, index: number) => {
    const step: WorkflowStep = {
      title: str(s?.title, 160),
      agent: str(s?.agent, 60),
      skill: str(s?.skill, 60),
      task: str(s?.task, 4000),
      expected: str(s?.expected, 1000),
      why: str(s?.why, 500),
    }
    // Champs facultatifs omis quand ils ne servent pas : un workflow du catalogue
    // enregistré sans changement reste identique à l'original. Sur la première étape,
    // la validation du plan joue déjà le rôle de la pause.
    if (index > 0 && s?.gate === true) step.gate = true
    const when = condition(s?.when)
    if (when) step.when = when
    return step
  })
  return {
    title: str(input.title, 160),
    description: str(input.description, 600),
    objective: str(input.objective, 1000),
    params,
    steps,
    deliverables: (Array.isArray(input.deliverables) ? input.deliverables : []).map((d: unknown) => str(d, 120)).filter(Boolean),
  }
}

/** Vérifications : erreurs bloquantes, avertissements, remarques. */
export async function validate(businessId: string, def: Omit<WorkflowDef, 'id'>): Promise<Issue[]> {
  const [agents, skills] = await Promise.all([
    db().agent.findMany({ where: { businessId }, select: { slug: true, enabled: true, skills: true } }),
    db().skill.findMany({ where: { businessId }, select: { slug: true, enabled: true } }),
  ])
  const issues: Issue[] = []
  if (!def.title) issues.push({ level: 'error', code: 'titleRequired' })
  if (!def.steps.length) issues.push({ level: 'error', code: 'noSteps' })
  if (def.steps.length > MAX_STEPS) issues.push({ level: 'error', code: 'tooManySteps', params: { max: MAX_STEPS } })

  const keys = new Set<string>()
  for (const param of def.params) {
    if (!KEY.test(param.key)) issues.push({ level: 'error', code: 'paramKey', params: { key: param.key || '—' } })
    else if (keys.has(param.key)) issues.push({ level: 'error', code: 'paramDuplicate', params: { key: param.key } })
    keys.add(param.key)
    if (!param.label) issues.push({ level: 'error', code: 'paramLabel', params: { key: param.key || '—' } })
  }

  const used = new Set<string>()
  const scan = (text: string, step?: number) => {
    for (const [, key] of text.matchAll(PLACEHOLDER)) {
      used.add(key!)
      if (!keys.has(key!)) issues.push({ level: 'error', code: 'unknownPlaceholder', step, params: { key } })
    }
  }
  scan(`${def.title} ${def.objective}`)

  def.steps.forEach((step, index) => {
    const when = step.when
    if (when?.type === 'param') {
      const param = def.params.find(p => p.key && p.key === when.param)
      used.add(when.param)
      if (!param) issues.push({ level: 'error', code: 'conditionParam', step: index, params: { key: when.param || '—' } })
      else if (when.op === 'equals' && !when.value) issues.push({ level: 'error', code: 'conditionValue', step: index, params: { key: param.key } })
      else if (param.required && when.op === 'filled') issues.push({ level: 'info', code: 'conditionAlways', step: index, params: { key: param.key } })
      else if (param.required && when.op === 'empty') issues.push({ level: 'warning', code: 'conditionNever', step: index, params: { key: param.key } })
    }
    if (when?.type === 'result') {
      if (!when.text) issues.push({ level: 'error', code: 'conditionText', step: index })
      else if (index === 0) issues.push({ level: 'error', code: 'conditionFirst', step: index })
      else scan(when.text, index)
    }
    if (!step.title) issues.push({ level: 'error', code: 'stepTitle', step: index })
    if (!step.task) issues.push({ level: 'error', code: 'stepTask', step: index })
    const agent = agents.find(a => a.slug === step.agent)
    if (!step.agent) issues.push({ level: 'error', code: 'stepAgent', step: index })
    else if (!agent) issues.push({ level: 'error', code: 'agentUnknown', step: index, params: { agent: step.agent } })
    else if (!agent.enabled) issues.push({ level: 'warning', code: 'agentDisabled', step: index, params: { agent: step.agent } })
    if (step.skill) {
      const skill = skills.find(s => s.slug === step.skill)
      if (!skill) issues.push({ level: 'warning', code: 'skillUnknown', step: index, params: { skill: step.skill } })
      else if (!skill.enabled) issues.push({ level: 'warning', code: 'skillDisabled', step: index, params: { skill: step.skill } })
      else if (agent && !((agent.skills as unknown as string[]) ?? []).includes(step.skill)) issues.push({ level: 'info', code: 'skillOtherAgent', step: index, params: { skill: step.skill } })
    }
    scan(`${step.title} ${step.task} ${step.expected ?? ''}`, index)
  })
  for (const key of keys) if (key && !used.has(key)) issues.push({ level: 'warning', code: 'unusedParam', params: { key } })
  // Étapes consécutives confiées au même agent : souvent une seule étape suffit
  // (sauf si une pause ou une condition les sépare).
  def.steps.forEach((step, index) => {
    if (index && !step.gate && !step.when && step.agent && step.agent === def.steps[index - 1]!.agent && step.skill === def.steps[index - 1]!.skill) issues.push({ level: 'info', code: 'sameAgentTwice', step: index })
  })
  // Toutes les étapes dépendent d'un paramètre : le plan peut se retrouver vide au lancement.
  if (def.steps.length > 1 && def.steps.every(step => step.when?.type === 'param')) issues.push({ level: 'warning', code: 'allConditional' })
  return issues
}

// Clés triées : la base peut avoir réordonné les objets JSON (PostgreSQL, MySQL).
const fields = (def: Omit<WorkflowDef, 'id'>) => stableJson([def.title, def.description, def.objective, def.params, def.steps, def.deliverables])

function fromRow(row: { slug: string, title: string, description: string, objective: string, params: unknown, steps: unknown, deliverables: unknown }): WorkflowDef {
  return {
    id: row.slug,
    title: row.title,
    description: row.description,
    objective: row.objective,
    params: (row.params ?? []) as WorkflowParam[],
    steps: (row.steps ?? []) as WorkflowStep[],
    deliverables: (row.deliverables ?? []) as string[],
  }
}

/** Workflows du business : catalogue (éventuellement modifié ou masqué) et workflows créés. */
export async function listWorkflows(businessId: string, opts: { hidden?: boolean } = {}): Promise<WorkflowView[]> {
  const [{ workflows: base }, rows, agents, hooks] = await Promise.all([
    catalog(await languageOf(businessId)),
    db().workflow.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' } }),
    db().agent.findMany({ where: { businessId, enabled: true }, select: { slug: true } }),
    db().hook.findMany({ where: { businessId, action: 'workflow.propose' }, select: { params: true } }),
  ])
  const hookCount = (id: string) => hooks.filter(h => (h.params as Record<string, any>)?.workflow === id).length
  const view = (def: WorkflowDef, extra: Pick<WorkflowView, 'origin' | 'basedOn' | 'enabled' | 'updatedAt'>): WorkflowView => {
    const missing = [...new Set(def.steps.map(s => s.agent).filter(slug => !agents.some(a => a.slug === slug)))]
    return { ...def, ...extra, available: def.steps.some(s => agents.some(a => a.slug === s.agent)), missing, hooks: hookCount(def.id) }
  }

  const list: WorkflowView[] = []
  for (const item of base) {
    const def: WorkflowDef = { id: item.id, title: item.title, description: item.description, objective: item.objective, params: item.params, steps: item.steps, deliverables: item.deliverables }
    const row = rows.find(r => r.slug === item.id)
    if (!row) {
      list.push(view(def, { origin: 'catalog', basedOn: item.id, enabled: true, updatedAt: null }))
      continue
    }
    const own = fromRow(row)
    list.push(view(own, { origin: fields(own) === fields(def) ? 'catalog' : 'modified', basedOn: item.id, enabled: row.enabled, updatedAt: row.updatedAt }))
  }
  for (const row of rows) {
    if (base.some(item => item.id === row.slug)) continue
    list.push(view(fromRow(row), { origin: 'custom', basedOn: row.basedOn, enabled: row.enabled, updatedAt: row.updatedAt }))
  }
  return opts.hidden ? list : list.filter(w => w.enabled)
}

export async function getWorkflow(businessId: string, id: string): Promise<WorkflowView | null> {
  return (await listWorkflows(businessId, { hidden: true })).find(w => w.id === id) ?? null
}

/** Identifiant lisible et unique, tiré du titre. */
async function uniqueSlug(businessId: string, title: string): Promise<string> {
  const base = title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'workflow'
  const taken = new Set((await listWorkflows(businessId, { hidden: true })).map(w => w.id))
  let slug = base
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
  return slug
}

export async function saveWorkflow(businessId: string, id: string | null, input: Record<string, any>) {
  const def = normalize(input)
  const issues = await validate(businessId, def)
  const errors = issues.filter(i => i.level === 'error')
  if (errors.length) fail('workflows.invalid', { n: errors.length })
  const existing = id ? await getWorkflow(businessId, id) : null
  if (id && !existing) fail('orchestrator.unknownWorkflow', { workflow: id })
  const slug = existing?.id ?? await uniqueSlug(businessId, def.title)
  const data = { title: def.title, description: def.description, objective: def.objective, params: def.params as never, steps: def.steps as never, deliverables: def.deliverables as never }
  await db().workflow.upsert({
    where: { businessId_slug: { businessId, slug } },
    create: { businessId, slug, basedOn: existing?.basedOn ?? String(input.basedOn ?? ''), enabled: existing?.enabled ?? true, ...data },
    update: data,
  })
  await emit('workflow.updated', { id: slug, title: def.title }, { businessId, actor: 'user' })
  return { workflow: (await getWorkflow(businessId, slug))!, issues }
}

export async function duplicateWorkflow(businessId: string, id: string) {
  const source = await getWorkflow(businessId, id)
  if (!source) fail('orchestrator.unknownWorkflow', { workflow: id })
  const title = tl(await languageOf(businessId), 'workflows.copyTitle', { title: source.title })
  return saveWorkflow(businessId, null, { ...source, title, basedOn: source.basedOn || source.id })
}

/** Masquer / afficher : un workflow masqué n'est plus proposé ni lancé. */
export async function setWorkflowEnabled(businessId: string, id: string, enabled: boolean) {
  const current = await getWorkflow(businessId, id)
  if (!current) fail('orchestrator.unknownWorkflow', { workflow: id })
  const { id: _id, origin, basedOn, enabled: _enabled, available, missing, hooks, updatedAt, ...def } = current
  await db().workflow.upsert({
    where: { businessId_slug: { businessId, slug: id } },
    create: { businessId, slug: id, basedOn, enabled, ...def, params: def.params as never, steps: def.steps as never, deliverables: def.deliverables as never },
    update: { enabled },
  })
  // Version du catalogue réaffichée sans modification : plus besoin de copie.
  if (enabled && origin === 'catalog') await db().workflow.deleteMany({ where: { businessId, slug: id } })
  await emit('workflow.updated', { id, enabled }, { businessId, actor: 'user' })
  return getWorkflow(businessId, id)
}

/** Version modifiée d'un workflow du catalogue : retour à l'original. */
export async function resetWorkflow(businessId: string, id: string) {
  const current = await getWorkflow(businessId, id)
  if (!current || current.origin === 'custom') fail('workflows.notCatalog')
  await db().workflow.deleteMany({ where: { businessId, slug: id } })
  await emit('workflow.updated', { id, reset: true }, { businessId, actor: 'user' })
  return getWorkflow(businessId, id)
}

/** Suppression d'un workflow créé ; les automatisations qui le lançaient sont désactivées. */
export async function deleteWorkflow(businessId: string, id: string) {
  const current = await getWorkflow(businessId, id)
  if (!current) fail('orchestrator.unknownWorkflow', { workflow: id })
  if (current.origin !== 'custom') fail('workflows.catalogLocked')
  const hooks = await db().hook.findMany({ where: { businessId, action: 'workflow.propose' } })
  const linked = hooks.filter(h => (h.params as Record<string, any>)?.workflow === id)
  if (linked.length) await db().hook.updateMany({ where: { id: { in: linked.map(h => h.id) } }, data: { enabled: false } })
  await db().workflow.deleteMany({ where: { businessId, slug: id } })
  await emit('workflow.deleted', { id, title: current.title, hooksDisabled: linked.length }, { businessId, actor: 'user' })
  return { hooksDisabled: linked.length }
}
