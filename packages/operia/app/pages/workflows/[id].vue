<script setup lang="ts">
import { AlertCircle, AlertTriangle, ArrowLeft, Copy, Eye, EyeOff, GitBranch, Play, RotateCcw, Save, Trash2, UserCheck, Workflow } from 'lucide-vue-next'

// Éditeur visuel de workflows : le flux à gauche (déclenchement, paramètres, étapes,
// livrables), le bloc sélectionné à droite. Vérification en direct, aperçu avec des
// valeurs d'exemple, enregistrement, lancement et gestion (copie, masquage, retour à
// la version du catalogue, suppression).
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()
const route = useRoute()

const id = computed(() => String(route.params.id))
const isNew = computed(() => id.value === 'new')
const workflow = ref<any>(null)
const draft = ref<any>(null)
const baseline = ref('')
const agents = ref<any[]>([])
const skills = ref<any[]>([])
const hooksAll = ref<any[]>([])
const events = ref<string[]>([])
const selected = ref('general')
const issues = ref<any[]>([])
const saving = ref(false)
const preview = ref<Record<string, string> | null>(null)
const launching = ref<Record<string, string> | null>(null)

// Brouillon rédigé par l'orchestrateur (page Automatisations), repris ici une seule fois.
const pendingDraft = useState<any>('workflow.draft', () => null)

const uid = () => crypto.randomUUID()
// Condition toujours présente dans le brouillon (formulaire lié) ; type vide = toujours exécutée.
const blankWhen = (when: any = null) => ({ type: when?.type ?? '', param: when?.param ?? '', op: when?.op ?? 'filled', value: when?.value ?? '', text: when?.text ?? '' })
const blankStep = (agent = '') => ({ uid: uid(), title: '', agent, skill: '', task: '', expected: '', why: '', gate: false, when: blankWhen() })
function toDraft(source: any) {
  return {
    title: source.title ?? '',
    description: source.description ?? '',
    objective: source.objective ?? '',
    params: (source.params ?? []).map((p: any) => ({ uid: uid(), key: p.key ?? '', label: p.label ?? '', required: Boolean(p.required), keyTouched: true })),
    steps: (source.steps ?? []).map((s: any) => ({ uid: uid(), title: s.title ?? '', agent: s.agent ?? '', skill: s.skill ?? '', task: s.task ?? '', expected: s.expected ?? '', why: s.why ?? '', gate: Boolean(s.gate), when: blankWhen(s.when) })),
    deliverables: [...(source.deliverables ?? [])],
  }
}
function payload() {
  const d = draft.value
  return {
    title: d.title,
    description: d.description,
    objective: d.objective,
    params: d.params.map(({ key, label, required }: any) => ({ key, label, required })),
    steps: d.steps.map(({ uid: _uid, gate, when, ...step }: any, index: number) => ({
      ...step,
      // Même forme que le serveur : champs facultatifs omis quand ils ne servent pas.
      ...(index > 0 && gate ? { gate: true } : {}),
      ...(when.type === 'param' ? { when: { type: 'param', param: when.param, op: when.op, ...(when.op === 'equals' ? { value: when.value } : {}) } } : {}),
      ...(when.type === 'result' ? { when: { type: 'result', text: when.text } } : {}),
    })),
    deliverables: d.deliverables.filter((x: string) => x.trim()),
  }
}
const dirty = computed(() => Boolean(draft.value) && JSON.stringify(payload()) !== baseline.value)
const errors = computed(() => issues.value.filter(i => i.level === 'error'))
const warnings = computed(() => issues.value.filter(i => i.level === 'warning'))
const savedId = computed(() => (isNew.value ? null : workflow.value?.id ?? null))
const hooks = computed(() => hooksAll.value.filter(h => h.action === 'workflow.propose' && h.params?.workflow === savedId.value))

async function loadHooks() {
  const data = await api('/hooks')
  hooksAll.value = data.hooks
  events.value = Object.keys(data.events ?? {})
}

async function load() {
  if (!currentId.value) return
  const [agentData] = await Promise.all([api('/agents'), loadHooks()])
  agents.value = agentData.agents
  skills.value = agentData.skills.filter((s: any) => s.enabled)
  if (isNew.value) {
    workflow.value = null
    const fromOrchestrator = pendingDraft.value
    pendingDraft.value = null
    draft.value = fromOrchestrator ? toDraft(fromOrchestrator) : { ...toDraft({}), steps: [blankStep()] }
    // Brouillon de l'orchestrateur : pas encore enregistré ; workflow vierge : rien à perdre.
    baseline.value = fromOrchestrator ? '' : JSON.stringify(payload())
    selected.value = fromOrchestrator ? 'general' : `step:${draft.value.steps[0].uid}`
  }
  else {
    workflow.value = await api(`/workflows/${id.value}`)
    draft.value = toDraft(workflow.value)
    baseline.value = JSON.stringify(payload())
    selected.value = 'general'
  }
  await validate()
}

// ── Vérification en direct (le serveur fait foi) ──
let timer: ReturnType<typeof setTimeout> | undefined
async function validate() {
  if (!draft.value) return
  issues.value = (await api('/workflows/validate', { method: 'POST', body: { workflow: payload() } })).issues
}
watch(draft, () => {
  clearTimeout(timer)
  timer = setTimeout(validate, 400)
}, { deep: true })

// ── Flux : insertion, déplacement, copie, suppression d'étapes ──
function insert(index: number) {
  const previous = draft.value.steps[index - 1]
  const step = blankStep(previous?.agent ?? '')
  draft.value.steps.splice(index, 0, step)
  selected.value = `step:${step.uid}`
}
function move(from: number, to: number) {
  if (to < 0 || to >= draft.value.steps.length) return
  const [step] = draft.value.steps.splice(from, 1)
  draft.value.steps.splice(to, 0, step)
}
function duplicate(index: number) {
  const source = draft.value.steps[index]
  const copy = { ...source, uid: uid(), when: blankWhen(source.when) }
  draft.value.steps.splice(index + 1, 0, copy)
  selected.value = `step:${copy.uid}`
}
function toggleGate(index: number) {
  const step = draft.value.steps[index]
  if (step) step.gate = !step.gate
}
function removeStep(index: number) {
  const [step] = draft.value.steps.splice(index, 1)
  if (selected.value === `step:${step.uid}`) selected.value = 'general'
}

// ── Enregistrement ──
async function save() {
  if (errors.value.length) {
    toast(t('workflowEditor.fixErrors', { n: errors.value.length }), 'error')
    return
  }
  saving.value = true
  try {
    const body = { workflow: payload() }
    const result = isNew.value
      ? await api('/workflows', { method: 'POST', body })
      : await api(`/workflows/${id.value}`, { method: 'PUT', body })
    baseline.value = JSON.stringify(payload())
    toast(t('workflowEditor.saved'), 'success')
    if (isNew.value) await navigateTo(`/workflows/${result.workflow.id}`, { replace: true })
    else workflow.value = result.workflow
  }
  finally {
    saving.value = false
  }
}

// ── Aperçu et lancement ──
const render = (text: string, values: Record<string, string>) => String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => values[key] || `[${key}]`)
const agentName = (slug: string) => agents.value.find(a => a.slug === slug)?.name ?? slug
/** Aperçu : une condition sur un paramètre se décide avec les valeurs d'exemple. */
function leftOut(step: any, values: Record<string, string>): boolean {
  if (step.when?.type !== 'param' || !step.when.param) return false
  const value = String(values[step.when.param] ?? '').trim()
  if (step.when.op === 'filled') return !value
  if (step.when.op === 'empty') return Boolean(value)
  return value.toLocaleLowerCase() !== String(step.when.value ?? '').trim().toLocaleLowerCase()
}
function openPreview() {
  preview.value = Object.fromEntries(draft.value.params.filter((p: any) => p.key).map((p: any) => [p.key, '']))
}
function openLaunch() {
  launching.value = Object.fromEntries((workflow.value?.params ?? []).map((p: any) => [p.key, '']))
}
async function launch() {
  await api(`/workflows/${savedId.value}/start`, { method: 'POST', body: { params: launching.value } })
  launching.value = null
  toast(t('chat.planProposed'), 'success')
  navigateTo('/chat')
}

// ── Gestion ──
async function duplicateWorkflow() {
  const result = await api(`/workflows/${savedId.value}/duplicate`, { method: 'POST' })
  toast(t('workflowEditor.duplicated'), 'success')
  navigateTo(`/workflows/${result.workflow.id}`)
}
async function toggleEnabled() {
  workflow.value = await api(`/workflows/${savedId.value}`, { method: 'PATCH', body: { enabled: !workflow.value.enabled } })
  toast(workflow.value.enabled ? t('workflowEditor.shown') : t('workflowEditor.hidden'), 'success')
}
async function reset() {
  if (!(await confirm({ title: t('confirms.workflowReset.title'), text: t('workflowEditor.resetConfirm'), label: t('confirms.workflowReset.label'), danger: true }))) return
  await api(`/workflows/${savedId.value}/reset`, { method: 'POST' })
  toast(t('workflowEditor.resetDone'), 'success')
  await load()
}
async function remove() {
  if (!(await confirm({ title: t('confirms.workflow.title'), text: t('workflowEditor.deleteConfirm', { title: workflow.value.title }), label: t('confirms.workflow.label'), danger: true }))) return
  const result = await api(`/workflows/${savedId.value}`, { method: 'DELETE' })
  baseline.value = JSON.stringify(payload())
  toast(result.hooksDisabled ? t('workflowEditor.deletedHooks', { n: result.hooksDisabled }) : t('workflowEditor.deleted'), 'success')
  navigateTo('/automation?tab=workflows')
}

// ── Modifications non enregistrées ──
onBeforeRouteLeave(async () => {
  if (dirty.value && !(await confirm({ title: t('confirms.leave.title'), text: t('workflowEditor.leaveConfirm'), label: t('confirms.leave.label'), danger: true }))) return false
})
const beforeUnload = (event: BeforeUnloadEvent) => {
  if (dirty.value) event.preventDefault()
}
onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload)
  load()
})
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
watch(id, load)
</script>

<template>
  <div v-if="draft">
    <!-- Barre d'outils -->
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <NuxtLink to="/automation?tab=workflows" class="btn btn-ghost !px-2" :aria-label="t('workflowEditor.back')"><ArrowLeft class="size-4 rtl:rotate-180" /></NuxtLink>
      <div class="min-w-0 flex-1">
        <h1 class="flex items-center gap-2 truncate text-xl font-semibold"><Workflow class="size-5 shrink-0 text-brand-500" /> {{ draft.title || t('workflowEditor.untitled') }}</h1>
        <p class="muted mt-0.5 flex flex-wrap items-center gap-2 text-xs">
          <span v-if="workflow" class="badge">{{ t(`workflowEditor.origin.${workflow.origin}`) }}</span>
          <span v-if="workflow && !workflow.enabled" class="badge !bg-amber-500/15 !text-amber-700">{{ t('workflowEditor.hiddenBadge') }}</span>
          <span v-if="dirty" class="text-amber-600">{{ isNew ? t('workflowEditor.notSaved') : t('workflowEditor.unsaved') }}</span>
          <span v-else-if="workflow?.updatedAt">{{ t('workflowEditor.savedAt', { when: timeAgo(workflow.updatedAt) }) }}</span>
        </p>
      </div>
      <span v-if="errors.length" class="badge !bg-red-500/10 !text-red-600"><AlertCircle class="me-1 inline size-3" />{{ t('workflowEditor.errors', { n: errors.length }, errors.length) }}</span>
      <span v-else-if="warnings.length" class="badge !bg-amber-500/15 !text-amber-700"><AlertTriangle class="me-1 inline size-3" />{{ t('workflowEditor.warnings', { n: warnings.length }, warnings.length) }}</span>
      <button class="btn" type="button" @click="openPreview"><Eye class="size-4" /> {{ t('workflowEditor.preview') }}</button>
      <button v-if="savedId" v-show="can('contributor')" class="btn" type="button" :disabled="dirty || !workflow?.available || !workflow?.enabled" :title="dirty ? t('workflowEditor.saveBeforeLaunch') : ''" @click="openLaunch"><Play class="size-4 rtl:rotate-180" /> {{ t('automation.prepare') }}</button>
      <button v-if="can('manager')" class="btn btn-primary" type="button" :disabled="saving || (!dirty && !isNew)" @click="save"><Save class="size-4" /> {{ t('actions.save') }}</button>
    </div>

    <ReadOnlyNotice role="manager" />
    <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <!-- Flux -->
      <section class="card overflow-hidden p-4 sm:p-6" style="background-image: radial-gradient(var(--border) 1px, transparent 1px); background-size: 18px 18px">
        <button type="button" class="mx-auto mb-4 block w-full max-w-xl rounded-xl border p-4 text-start transition" :class="selected === 'general' ? 'border-brand-500 ring-1 ring-brand-500' : 'hover:border-brand-400'" style="background: var(--surface); border-color: var(--border)" @click="selected = 'general'">
          <span class="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{{ t('workflowEditor.sections.general') }}</span>
          <span class="block font-medium" :class="draft.title ? '' : 'muted italic'">{{ draft.title || t('workflowEditor.placeholders.title') }}</span>
          <span v-if="draft.description" class="muted mt-0.5 block text-sm">{{ draft.description }}</span>
          <span v-if="draft.objective" class="mt-1 block text-xs"><span class="muted">{{ t('workflowEditor.fields.objective') }} :</span> {{ draft.objective }}</span>
        </button>
        <WorkflowFlow
          :draft="draft"
          :selected="selected"
          :agents="agents"
          :hooks="hooks"
          :issues="issues"
          @select="selected = $event"
          @insert="insert"
          @move="move"
          @remove="removeStep"
          @duplicate="duplicate"
          @toggle-gate="toggleGate"
        />
      </section>

      <!-- Panneau du bloc sélectionné -->
      <aside class="card self-start p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
        <WorkflowInspector
          :draft="draft"
          :selected="selected"
          :agents="agents"
          :skills="skills"
          :hooks="hooks"
          :events="events"
          :workflow-id="savedId"
          :issues="issues"
          @remove-step="removeStep"
          @hooks-changed="loadHooks"
        />
        <div v-if="selected === 'general' && workflow" class="mt-5 space-y-2 border-t pt-4" style="border-color: var(--border)">
          <p class="label">{{ t('workflowEditor.manage') }}</p>
          <div class="flex flex-wrap gap-2">
            <button v-if="can('manager')" class="btn !py-1 text-xs" type="button" @click="duplicateWorkflow"><Copy class="size-3.5" /> {{ t('workflowEditor.duplicate') }}</button>
            <button v-if="can('manager')" class="btn !py-1 text-xs" type="button" @click="toggleEnabled"><component :is="workflow.enabled ? EyeOff : Eye" class="size-3.5" /> {{ workflow.enabled ? t('workflowEditor.hide') : t('workflowEditor.show') }}</button>
            <button v-if="workflow.origin === 'modified'" v-show="can('manager')" class="btn !py-1 text-xs" type="button" @click="reset"><RotateCcw class="size-3.5" /> {{ t('workflowEditor.reset') }}</button>
            <button v-if="workflow.origin === 'custom'" v-show="can('manager')" class="btn btn-ghost !py-1 text-xs text-red-500" type="button" @click="remove"><Trash2 class="size-3.5" /> {{ t('actions.delete') }}</button>
          </div>
          <p v-if="workflow.missing.length" class="text-xs text-amber-600">{{ t('workflowEditor.missingAgents', { agents: workflow.missing.join(', ') }) }}</p>
        </div>
      </aside>
    </div>

    <!-- Aperçu : le plan tel qu'il sera proposé -->
    <Modal :open="Boolean(preview)" size="lg" :title="t('workflowEditor.previewTitle')" @close="preview = null">
      <div v-if="preview" class="space-y-4">
        <div v-if="Object.keys(preview).length" class="grid gap-3 sm:grid-cols-2">
          <div v-for="param in draft.params.filter((p: any) => p.key)" :key="param.uid">
            <label class="label" :for="`preview-${param.key}`">{{ param.label || param.key }}<span v-if="param.required"> *</span></label>
            <input :id="`preview-${param.key}`" v-model="preview[param.key]" class="input" :placeholder="t('workflowEditor.sampleValue')">
          </div>
        </div>
        <div class="rounded-lg p-4" style="background: var(--surface-2)">
          <p class="font-semibold">{{ render(draft.title, preview) }}</p>
          <p v-if="draft.objective" class="muted mt-1 text-sm">{{ render(draft.objective, preview) }}</p>
          <ol class="mt-3 space-y-3">
            <template v-for="(step, index) in draft.steps" :key="step.uid">
              <li v-if="Number(index) > 0 && step.gate && !leftOut(step, preview)" class="flex items-center gap-2 ps-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                <UserCheck class="size-4 shrink-0" /> {{ t('workflowEditor.control.previewGate') }}
              </li>
              <li class="flex gap-3" :class="leftOut(step, preview) ? 'opacity-50' : ''">
                <span class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" :class="leftOut(step, preview) ? 'bg-slate-400' : 'bg-brand-500'">{{ Number(index) + 1 }}</span>
                <div class="min-w-0">
                  <p class="text-sm font-medium" :class="leftOut(step, preview) ? 'line-through' : ''">{{ render(step.title, preview) }} <span class="muted font-normal">— {{ agentName(step.agent) }}{{ step.skill ? ` · ${step.skill}` : '' }}</span></p>
                  <p v-if="leftOut(step, preview)" class="muted mt-0.5 flex items-center gap-1 text-xs"><GitBranch class="size-3.5 shrink-0" /> {{ t('workflowEditor.control.previewSkipped') }}</p>
                  <template v-else>
                    <p v-if="step.when?.type === 'result' && step.when.text" class="mt-0.5 flex items-start gap-1 text-xs text-violet-700 dark:text-violet-300"><GitBranch class="mt-px size-3.5 shrink-0" /> {{ t('workflowEditor.control.previewCheck', { text: render(step.when.text, preview) }) }}</p>
                    <p class="mt-0.5 whitespace-pre-line text-sm">{{ render(step.task, preview) }}</p>
                    <p v-if="step.expected" class="muted mt-0.5 text-xs">{{ t('workflowEditor.expectedLine', { text: render(step.expected, preview) }) }}</p>
                  </template>
                </div>
              </li>
            </template>
          </ol>
          <p v-if="payload().deliverables.length" class="muted mt-3 text-xs">{{ t('workflowEditor.deliverablesLine', { list: payload().deliverables.join(' · ') }) }}</p>
        </div>
        <p class="muted text-xs">{{ t('workflowEditor.previewHint') }}</p>
      </div>
    </Modal>

    <!-- Lancement -->
    <Modal :open="Boolean(launching)" size="md" :title="workflow?.title ?? ''" @close="launching = null">
      <div v-if="launching">
        <div v-for="param in workflow.params" :key="param.key" class="mb-3">
          <label class="label" :for="`launch-${param.key}`">{{ param.label }}<span v-if="param.required"> *</span></label>
          <input :id="`launch-${param.key}`" v-model="launching[param.key]" class="input">
        </div>
        <p class="muted text-xs">{{ t('automation.planHint') }}</p>
      </div>
      <template #footer>
        <button class="btn" @click="launching = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="launch">{{ t('chat.preparePlan') }}</button>
      </template>
    </Modal>
  </div>
  <PageSkeleton v-else />
</template>
