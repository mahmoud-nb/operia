<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Pause, Play, Save, Trash2 } from 'lucide-vue-next'

// Une routine : son enchaînement d'étapes à gauche ; à droite, quand et pour qui elle
// tourne, puis ses passages. Une nouvelle routine part d'une page blanche ou d'un modèle.
const { api, currentId, business, state, toast } = useApp()
const { t } = useI18n()
const { licensed } = useLicense()
const { confirm } = useConfirm()
const { weekdays, time, rhythm } = useRoutines()
const { confirmEnable } = useRoutineSwitch()
const route = useRoute()

const id = computed(() => String(route.params.id))
const isNew = computed(() => id.value === 'new')
const routine = ref<any>(null)
const draft = ref<any>(null)
const baseline = ref('')
const opened = ref('')
const agents = ref<any[]>([])
const workflows = ref<any[]>([])
const busy = ref(false)

const REPORT_PERIODS = ['last_month', 'month', 'week', 'quarter'] as const
const VARIABLES = ['business', 'date', 'month'].map(name => `{{${name}}}`).join(', ')
const RHYTHMS = ['manual', 'day', 'week', 'month'] as const
const isWork = (step: any) => ['agent', 'workflow'].includes(step?.type)
/** Pause et condition portent sur le travail d'agents de l'étape d'avant. */
const follows = (index: number) => isWork(draft.value.steps[index - 1])

function toStep(source: any) {
  const kind = stepKind(source)
  return { id: source.id ?? crypto.randomUUID(), type: source.type, kind, title: source.title ?? '', agent: source.agent ?? '', skill: source.skill ?? '', task: source.task ?? '', gate: Boolean(source.gate), condition: source.condition ?? '', workflow: source.workflow ?? '', params: { ...source.params }, period: source.period ?? 'last_month' }
}
function toDraft(source: any) {
  return { name: source.name ?? '', description: source.description ?? '', scope: source.scope ?? 'business', targets: [...(source.targets ?? [])], every: source.every ?? 'week', day: source.day ?? 1, hour: source.hour ?? 8, steps: (source.steps ?? []).map(toStep) }
}
const dirty = computed(() => Boolean(draft.value) && (isNew.value || JSON.stringify(draft.value) !== baseline.value))
const paramsOf = (step: any) => workflows.value.find(w => w.id === step.workflow)?.params ?? []
const cleanTitle = (title: string) => title.replace(/\s*:?\s*\{\{.*?\}\}/g, '')

async function load() {
  if (!currentId.value) return
  const [agentData, workflowData] = await Promise.all([api('/agents'), api('/workflows')])
  agents.value = agentData.agents.filter((agent: any) => agent.enabled && agent.slug !== 'orchestrator')
  workflows.value = workflowData
  if (isNew.value) {
    const { templates } = await api('/routines')
    const template = templates.find((item: any) => item.id === route.query.template)
    draft.value = toDraft(template ?? { steps: [] })
    return
  }
  show(await api(`/routines/${id.value}`))
}
function show(value: any) {
  routine.value = value
  draft.value = toDraft(value)
  baseline.value = JSON.stringify(draft.value)
}
/** Passages mis à jour en direct, sans toucher à ce qui est en cours de saisie. */
async function follow() {
  if (isNew.value || !routine.value) return
  const fresh = await api(`/routines/${id.value}`, { silent: true })
  routine.value = { ...routine.value, runs: fresh.runs, active: fresh.active, next: fresh.next, averageCost: fresh.averageCost, enabled: fresh.enabled }
}

function add(kind: RoutineStepKind) {
  const type = ['collect', 'report', 'workflow'].includes(kind) ? kind : 'agent'
  const step = toStep({ type, kind, title: t(`routines.kinds.${kind}.label`), workflow: kind === 'workflow' ? workflows.value[0]?.id : '' })
  draft.value.steps.push(step)
  opened.value = step.id
  nextTick(() => document.getElementById(`step-${step.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}
function move(from: number, to: number) {
  if (to < 0 || to >= draft.value.steps.length) return
  const [step] = draft.value.steps.splice(from, 1)
  draft.value.steps.splice(to, 0, step)
}

const payload = () => ({ ...draft.value, ...(isNew.value && route.query.template ? { template: route.query.template } : {}) })
async function save(): Promise<boolean> {
  busy.value = true
  try {
    if (isNew.value) {
      const created = await api('/routines', { method: 'POST', body: payload() })
      toast(t('routines.saved'), 'success')
      await navigateTo(`/routines/${created.id}`, { replace: true })
      return true
    }
    show(await api(`/routines/${id.value}`, { method: 'PATCH', body: payload() }))
    toast(t('routines.saved'), 'success')
    return true
  }
  catch {
    return false
  }
  finally {
    busy.value = false
  }
}
async function toggle() {
  if (dirty.value && !(await save())) return
  if (!routine.value.enabled && !(await confirmEnable(routine.value))) return
  show(await api(`/routines/${id.value}`, { method: 'PATCH', body: { enabled: !routine.value.enabled } }))
  toast(t(routine.value.enabled ? 'routines.enabledToast' : 'routines.disabledToast'), 'success')
}
async function run() {
  if (dirty.value && !(await save())) return
  busy.value = true
  try {
    await api(`/routines/${id.value}/run`, { method: 'POST' })
    toast(t('routines.started'), 'success')
    await follow()
  }
  finally {
    busy.value = false
  }
}
async function remove() {
  if (!(await confirm({ title: t('routines.delete.title', { name: routine.value.name }), text: t('routines.delete.text'), label: t('routines.delete.label'), danger: true }))) return
  await api(`/routines/${id.value}`, { method: 'DELETE' })
  baseline.value = JSON.stringify(draft.value)
  navigateTo('/automation?tab=routines')
}

onBeforeRouteLeave(async (to) => {
  if (!dirty.value || busy.value || (isNew.value && !draft.value.steps.length) || to.path.startsWith('/routines/')) return true
  return confirm({ title: t('routines.leave.title'), text: t('routines.leave.text'), label: t('routines.leave.label'), danger: true })
})
onMounted(load)
watch(id, load)
useLive(['routine.', 'approval.', 'mission.', 'task.'], follow, 600)
</script>

<template>
  <div>
    <NuxtLink to="/automation?tab=routines" class="muted mb-3 inline-flex items-center gap-1 text-sm hover:underline"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('routines.back') }}</NuxtLink>
    <PageSkeleton v-if="!draft" />
    <template v-else>
      <PageHeader :title="isNew ? t('routines.create') : routine.name" :subtitle="t('routines.editorSubtitle')">
        <button v-if="!isNew" v-show="can('manager')" class="btn btn-ghost btn-icon" :aria-label="t('routines.delete.label')" :title="t('routines.delete.label')" @click="remove"><Trash2 class="size-4" /></button>
        <button v-if="!isNew" v-show="can('contributor')" class="btn" :disabled="busy || routine.active > 0" @click="run"><Play class="size-4 rtl:rotate-180" /> {{ t('routines.runNow') }}</button>
        <button v-if="dirty" v-show="can('manager')" class="btn btn-primary" :disabled="busy" @click="save"><Save class="size-4" /> {{ t('actions.save') }}</button>
      </PageHeader>
      <ReadOnlyNotice role="manager" />

      <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div class="min-w-0 space-y-4">
          <section class="card space-y-3 p-4">
            <div><label class="label" for="routine-name">{{ t('routines.fields.name') }}</label><input id="routine-name" v-model="draft.name" class="input" dir="auto" :placeholder="t('routines.fields.namePlaceholder')"></div>
            <div><label class="label" for="routine-description">{{ t('routines.fields.description') }}</label><textarea id="routine-description" v-model="draft.description" class="input" rows="2" dir="auto" /></div>
          </section>

          <section>
            <h2 class="mb-2 text-sm font-semibold">{{ t('routines.stepsTitle') }}</h2>
            <p v-if="!draft.steps.length" class="muted mb-3 text-sm">{{ t('routines.stepsEmpty') }}</p>
            <ol class="space-y-2">
              <li v-for="(step, index) in draft.steps" :id="`step-${step.id}`" :key="step.id" class="card">
                <div class="flex items-center gap-2 p-3">
                  <button class="flex min-w-0 flex-1 items-center gap-3 text-start" :aria-expanded="opened === step.id" @click="opened = opened === step.id ? '' : step.id">
                    <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-300"><component :is="STEP_ICONS[step.kind]" class="size-4" /></span>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-sm font-medium">{{ Number(index) + 1 }}. <bdi>{{ step.title }}</bdi></span>
                      <span class="muted block truncate text-xs">{{ t(`routines.kinds.${step.kind}.label`) }}<template v-if="step.type === 'agent' && step.agent"> · {{ agentLabel(step.agent) }}</template><template v-if="step.gate && follows(Number(index))"> · {{ t('routines.fields.gateShort') }}</template></span>
                    </span>
                    <ChevronDown class="muted size-4 shrink-0 transition" :class="opened === step.id ? '' : '-rotate-90 rtl:rotate-90'" />
                  </button>
                  <button class="btn btn-ghost !p-1.5" :disabled="index === 0" :aria-label="t('routines.up')" :title="t('routines.up')" @click="move(Number(index), Number(index) - 1)"><ArrowUp class="size-4" /></button>
                  <button class="btn btn-ghost !p-1.5" :disabled="Number(index) === draft.steps.length - 1" :aria-label="t('routines.down')" :title="t('routines.down')" @click="move(Number(index), Number(index) + 1)"><ArrowDown class="size-4" /></button>
                  <button class="btn btn-ghost !p-1.5" :aria-label="t('routines.removeStep')" :title="t('routines.removeStep')" @click="draft.steps.splice(Number(index), 1)"><Trash2 class="size-4" /></button>
                </div>
                <div v-if="opened === step.id" class="row-sep space-y-3 p-4">
                  <p class="muted text-xs">{{ t(`routines.kinds.${step.kind}.hint`) }}</p>
                  <div><label class="label" :for="`title-${step.id}`">{{ t('routines.fields.stepTitle') }}</label><input :id="`title-${step.id}`" v-model="step.title" class="input" dir="auto"></div>
                  <template v-if="step.type === 'agent'">
                    <div>
                      <label class="label" :for="`task-${step.id}`">{{ t('routines.fields.task') }}</label>
                      <textarea :id="`task-${step.id}`" v-model="step.task" class="input" rows="5" dir="auto" :placeholder="t(`routines.kinds.${step.kind}.placeholder`)" />
                      <p class="muted mt-1 text-xs">{{ t('routines.fields.variables', { vars: VARIABLES }) }}</p>
                    </div>
                    <div>
                      <label class="label" :for="`agent-${step.id}`">{{ t('routines.fields.agent') }}</label>
                      <select :id="`agent-${step.id}`" v-model="step.agent" class="input"><option value="">{{ t('routines.fields.agentAuto') }}</option><option v-for="agent in agents" :key="agent.slug" :value="agent.slug">{{ agent.name }}</option></select>
                    </div>
                  </template>
                  <template v-else-if="step.type === 'workflow'">
                    <div>
                      <label class="label" :for="`workflow-${step.id}`">{{ t('routines.kinds.workflow.label') }}</label>
                      <select :id="`workflow-${step.id}`" v-model="step.workflow" class="input"><option v-for="workflow in workflows" :key="workflow.id" :value="workflow.id">{{ cleanTitle(workflow.title) }}</option></select>
                    </div>
                    <div v-for="param in paramsOf(step)" :key="param.key"><label class="label" :for="`param-${step.id}-${param.key}`">{{ param.label }}<span v-if="param.required"> *</span></label><input :id="`param-${step.id}-${param.key}`" v-model="step.params[param.key]" class="input" dir="auto"></div>
                  </template>
                  <div v-else-if="step.type === 'report'">
                    <label class="label" :for="`period-${step.id}`">{{ t('reports.new.period') }}</label>
                    <select :id="`period-${step.id}`" v-model="step.period" class="input"><option v-for="period in REPORT_PERIODS" :key="period" :value="period">{{ t(`reports.periods.${period}`) }}</option></select>
                  </div>
                  <template v-if="isWork(step) && follows(Number(index))">
                    <label class="flex items-start gap-2 text-sm"><input v-model="step.gate" type="checkbox" class="mt-1"> <span>{{ t('routines.fields.gate') }} <span class="muted block text-xs">{{ t('routines.fields.gateHint') }}</span></span></label>
                    <div v-if="step.type === 'agent'"><label class="label" :for="`condition-${step.id}`">{{ t('routines.fields.condition') }}</label><input :id="`condition-${step.id}`" v-model="step.condition" class="input" dir="auto" :placeholder="t('routines.fields.conditionPlaceholder')"></div>
                  </template>
                </div>
              </li>
            </ol>
            <div class="mt-3 rounded-xl border border-dashed p-3" style="border-color: var(--border-strong)">
              <p class="label">{{ t('routines.addStep') }}</p>
              <div class="flex flex-wrap gap-2">
                <button v-for="kind in ROUTINE_STEPS" :key="kind" class="btn !py-1.5 text-xs" :title="t(`routines.kinds.${kind}.hint`)" @click="add(kind)"><component :is="STEP_ICONS[kind]" class="size-4 text-brand-500" /> {{ t(`routines.kinds.${kind}.label`) }}</button>
              </div>
            </div>
          </section>
        </div>

        <div class="space-y-4 lg:sticky lg:top-20">
          <section v-if="!isNew && routine.every !== 'manual'" class="card p-4">
            <p class="flex items-center gap-2 text-sm font-semibold"><span class="size-2 rounded-full" :class="routine.enabled ? 'bg-emerald-500' : 'bg-slate-400'" /> {{ t(routine.enabled ? 'routines.on' : 'routines.offTitle') }}</p>
            <p class="muted mt-1 text-xs">{{ routine.enabled ? t('routines.next', { date: formatDate(routine.next) }) : t('routines.offText') }}</p>
            <button class="btn mt-3 w-full" :class="routine.enabled ? '' : 'btn-primary'" :disabled="busy" @click="toggle"><component :is="routine.enabled ? Pause : Play" class="size-4 rtl:rotate-180" /> {{ t(routine.enabled ? 'routines.turnOff' : 'routines.turnOn') }}</button>
          </section>
          <section class="card space-y-4 p-4">
            <div>
              <label class="label" for="routine-every">{{ t('routines.fields.every') }}</label>
              <select id="routine-every" v-model="draft.every" class="input" @change="draft.day = 1"><option v-for="every in RHYTHMS" :key="every" :value="every">{{ t(`routines.every.${every}`) }}</option></select>
            </div>
            <div v-if="draft.every !== 'manual'" class="grid grid-cols-2 gap-3">
              <div v-if="draft.every === 'week'"><label class="label" for="routine-day">{{ t('automation.day') }}</label><select id="routine-day" v-model.number="draft.day" class="input"><option v-for="(name, index) in weekdays" :key="name" :value="index + 1">{{ name }}</option></select></div>
              <div v-else-if="draft.every === 'month'"><label class="label" for="routine-day">{{ t('automation.day') }}</label><select id="routine-day" v-model.number="draft.day" class="input"><option v-for="n in 28" :key="n" :value="n">{{ n }}</option><option :value="31">{{ t('routines.lastDay') }}</option></select></div>
              <div><label class="label" for="routine-hour">{{ t('automation.hour') }}</label><select id="routine-hour" v-model.number="draft.hour" class="input"><option v-for="n in 24" :key="n" :value="n - 1">{{ time(n - 1) }}</option></select></div>
            </div>
            <p class="muted text-xs">{{ rhythm(draft) }}<template v-if="draft.every !== 'manual'">. {{ t('routines.computerOn') }}</template></p>
            <fieldset>
              <legend class="label">{{ t('routines.fields.scope') }}</legend>
              <label class="flex min-h-8 items-center gap-2 text-sm"><input v-model="draft.scope" type="radio" value="business"> <span class="truncate">{{ t('routines.scope.business', { name: (!isNew && routine.scope === 'business' ? routine.businesses[0]?.name : business?.name) ?? '' }) }}</span></label>
              <label class="flex min-h-8 items-center gap-2 text-sm"><input v-model="draft.scope" type="radio" value="all" :disabled="!licensed('shared-routines')"> {{ t('routines.scope.all') }}</label>
              <label class="flex min-h-8 items-center gap-2 text-sm"><input v-model="draft.scope" type="radio" value="selection" :disabled="!licensed('shared-routines')"> {{ t('routines.scope.selection') }}</label>
              <LicenseNotice v-if="draft.scope !== 'business' || (state?.businesses.length ?? 0) > 1" feature="shared-routines" class="mt-2" />
              <div v-if="draft.scope === 'selection'" class="mt-1 max-h-52 overflow-y-auto ps-6">
                <label v-for="item in state?.businesses" :key="item.id" class="flex min-h-8 items-center gap-2 text-sm"><input v-model="draft.targets" type="checkbox" :value="item.id"> <span class="truncate" dir="auto">{{ item.name }}</span></label>
              </div>
            </fieldset>
            <p v-if="!isNew && routine.averageCost" class="muted text-xs">{{ t('routines.averageCost', { cost: formatCost(routine.averageCost) }) }}</p>
          </section>
        </div>
      </div>

      <section v-if="!isNew && routine.runs.length" class="mt-7">
        <h2 class="mb-2 text-sm font-semibold">{{ t('routines.recent') }}</h2>
        <RoutineRuns :runs="routine.runs" by-business @changed="follow" />
      </section>
    </template>
  </div>
</template>
