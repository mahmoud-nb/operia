<script setup lang="ts">
import { AlertCircle, AlertTriangle, GitBranch, Info, Plus, Trash2, UserCheck, X, Zap } from 'lucide-vue-next'

// Panneau de l'éditeur de workflows : modifie le bloc sélectionné dans le flux
// (informations générales, paramètres, étape, livrables, déclenchement).
const props = defineProps<{
  draft: any
  selected: string
  agents: any[]
  skills: any[]
  hooks: any[]
  events: string[]
  workflowId: string | null
  issues: any[]
}>()
const emit = defineEmits<{ removeStep: [index: number], hooksChanged: [] }>()
const { api, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()

const stepIndex = computed(() => (props.selected.startsWith('step:') ? props.draft.steps.findIndex((s: any) => `step:${s.uid}` === props.selected) : -1))
const step = computed(() => (stepIndex.value >= 0 ? props.draft.steps[stepIndex.value] : null))
const agent = computed(() => props.agents.find(a => a.slug === step.value?.agent))
const agentSkills = computed(() => props.skills.filter(s => ((agent.value?.skills ?? []) as string[]).includes(s.slug)))
const otherSkills = computed(() => props.skills.filter(s => !((agent.value?.skills ?? []) as string[]).includes(s.slug)))
const skill = computed(() => props.skills.find(s => s.slug === step.value?.skill))
const byDepartment = computed(() => {
  const groups = new Map<string, any[]>()
  for (const item of props.agents.filter(a => a.slug !== 'orchestrator')) groups.set(item.department, [...(groups.get(item.department) ?? []), item])
  return [...groups.entries()]
})
const ownIssues = computed(() => props.issues.filter((i) => {
  if (props.selected === 'general') return i.step === undefined && ['titleRequired', 'noSteps', 'tooManySteps', 'unknownPlaceholder', 'allConditional'].includes(i.code)
  if (props.selected === 'params') return ['paramKey', 'paramDuplicate', 'paramLabel', 'unusedParam'].includes(i.code)
  return i.step !== undefined && i.step === stepIndex.value
}))

// ── Paramètres : clé dérivée du libellé tant qu'elle n'a pas été modifiée ──
const keyFrom = (label: string) => label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'p_$1').slice(0, 30)
function onLabel(param: any) {
  if (!param.keyTouched) param.key = keyFrom(param.label) || param.key
}
function addParam() {
  props.draft.params.push({ uid: crypto.randomUUID(), key: '', label: '', required: false, keyTouched: false })
}

// ── Insertion d'un paramètre {{clé}} à l'endroit du curseur ──
const fields = ref<Record<string, HTMLTextAreaElement | null>>({})
const marker = (key: string) => `${'{'.repeat(2)}${key}${'}'.repeat(2)}`
function insertParam(target: any, prop: string, field: string, key: string) {
  const el = fields.value[field]
  const value = String(target[prop] ?? '')
  const at = el ? el.selectionStart ?? value.length : value.length
  target[prop] = `${value.slice(0, at)}${marker(key)}${value.slice(at)}`
  nextTick(() => {
    el?.focus()
    el?.setSelectionRange(at + marker(key).length, at + marker(key).length)
  })
}
const usableParams = computed(() => props.draft.params.filter((p: any) => p.key))

// Condition sur un paramètre : le premier paramètre est proposé d'office.
watch(() => step.value?.when?.type, (type) => {
  if (type === 'param' && step.value && !step.value.when.param && usableParams.value[0]) step.value.when.param = usableParams.value[0].key
})

// ── Déclenchement : automatisations qui proposent ce workflow ──
const newTrigger = ref({ event: 'schedule.weekly', autoApprove: false })
async function addTrigger() {
  if (!props.workflowId) return
  const body: any = { event: newTrigger.value.event, action: 'workflow.propose', params: { workflow: props.workflowId, autoApprove: newTrigger.value.autoApprove } }
  if (body.event.startsWith('schedule.')) Object.assign(body.params, { day: 1, hour: 8 })
  await api('/hooks', { method: 'POST', body })
  toast(t('workflowEditor.triggerAdded'), 'success')
  emit('hooksChanged')
}
async function toggleHook(hook: any) {
  await api(`/hooks/${hook.id}`, { method: 'PATCH', body: { enabled: !hook.enabled } })
  emit('hooksChanged')
}
async function removeHook(hook: any) {
  if (!(await confirm({ title: t('confirms.hook.title', { name: hook.name }), text: t('confirms.hook.text'), label: t('confirms.hook.label'), danger: true }))) return
  await api(`/hooks/${hook.id}`, { method: 'DELETE' })
  emit('hooksChanged')
}
</script>

<template>
  <div class="space-y-4">
    <!-- Remarques sur le bloc sélectionné -->
    <ul v-if="ownIssues.length" class="space-y-1">
      <li v-for="(issue, index) in ownIssues" :key="index" class="flex items-start gap-1.5 text-xs" :class="issue.level === 'error' ? 'text-red-500' : issue.level === 'warning' ? 'text-amber-600' : 'muted'">
        <AlertCircle v-if="issue.level === 'error'" class="mt-px size-3.5 shrink-0" />
        <AlertTriangle v-else-if="issue.level === 'warning'" class="mt-px size-3.5 shrink-0" />
        <Info v-else class="mt-px size-3.5 shrink-0" />
        {{ t(`workflowEditor.issues.${issue.code}`, issue.params ?? {}) }}
      </li>
    </ul>

    <!-- Informations générales -->
    <template v-if="selected === 'general'">
      <h3 class="text-sm font-semibold">{{ t('workflowEditor.sections.general') }}</h3>
      <div><label class="label" for="wf-title">{{ t('workflowEditor.fields.title') }}</label><input id="wf-title" v-model="draft.title" class="input" :placeholder="t('workflowEditor.placeholders.title')"></div>
      <div><label class="label" for="wf-description">{{ t('workflowEditor.fields.description') }}</label><textarea id="wf-description" v-model="draft.description" class="input" rows="2" :placeholder="t('workflowEditor.placeholders.description')" /></div>
      <div>
        <label class="label" for="wf-objective">{{ t('workflowEditor.fields.objective') }}</label>
        <textarea id="wf-objective" :ref="(el) => (fields.objective = el as HTMLTextAreaElement)" v-model="draft.objective" class="input" rows="3" :placeholder="t('workflowEditor.placeholders.objective')" />
        <div v-if="usableParams.length" class="mt-1 flex flex-wrap items-center gap-1">
          <span class="muted text-[11px]">{{ t('workflowEditor.insertParam') }}</span>
          <button v-for="param in usableParams" :key="param.uid" type="button" class="badge hover:!bg-brand-500/15" dir="ltr" @click="insertParam(draft, 'objective', 'objective', param.key)">{{ marker(param.key) }}</button>
        </div>
      </div>
      <p class="muted text-xs">{{ t('workflowEditor.generalHint') }}</p>
    </template>

    <!-- Paramètres -->
    <template v-else-if="selected === 'params'">
      <h3 class="text-sm font-semibold">{{ t('workflowEditor.nodes.params') }}</h3>
      <p class="muted text-xs">{{ t('workflowEditor.paramsHint') }}</p>
      <div v-for="(param, index) in draft.params" :key="param.uid" class="space-y-2 rounded-lg border p-3" style="border-color: var(--border)">
        <div class="flex items-center gap-2">
          <input v-model="param.label" class="input flex-1" :aria-label="t('workflowEditor.fields.paramLabel')" :placeholder="t('workflowEditor.placeholders.paramLabel')" @input="onLabel(param)">
          <button type="button" class="btn btn-ghost !p-1.5" :aria-label="t('actions.delete')" @click="draft.params.splice(index, 1)"><X class="size-4" /></button>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <label class="muted flex items-center gap-1.5 text-xs">{{ t('workflowEditor.fields.paramKey') }}
            <input v-model="param.key" class="input !w-36 !py-1 font-mono text-xs" dir="ltr" @input="param.keyTouched = true">
          </label>
          <label class="flex items-center gap-1.5 text-xs"><input v-model="param.required" type="checkbox"> {{ t('workflowEditor.fields.required') }}</label>
        </div>
      </div>
      <button type="button" class="btn !py-1 text-xs" @click="addParam"><Plus class="size-3.5" /> {{ t('workflowEditor.addParam') }}</button>
    </template>

    <!-- Étape -->
    <template v-else-if="step">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-semibold">{{ t('workflowEditor.stepN', { n: stepIndex + 1 }) }}</h3>
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs text-red-500" @click="emit('removeStep', stepIndex)"><Trash2 class="size-3.5" /> {{ t('workflowEditor.removeStep') }}</button>
      </div>
      <div><label class="label" for="step-title">{{ t('workflowEditor.fields.stepTitle') }}</label><input id="step-title" v-model="step.title" class="input" :placeholder="t('workflowEditor.placeholders.stepTitle')"></div>
      <div>
        <label class="label" for="step-agent">{{ t('workflowEditor.fields.agent') }}</label>
        <select id="step-agent" v-model="step.agent" class="input">
          <option value="" disabled>{{ t('workflowEditor.chooseAgent') }}</option>
          <optgroup v-for="[department, list] in byDepartment" :key="department" :label="departmentLabel(department)">
            <option v-for="item in list" :key="item.slug" :value="item.slug">{{ item.name }}{{ item.enabled ? '' : ` (${t('workflowEditor.disabled')})` }}</option>
          </optgroup>
        </select>
        <p v-if="agent" class="muted mt-1 text-xs">{{ agent.mission }}</p>
      </div>
      <div>
        <label class="label" for="step-skill">{{ t('workflowEditor.fields.skill') }}</label>
        <select id="step-skill" v-model="step.skill" class="input">
          <option value="">{{ t('workflowEditor.noSkill') }}</option>
          <optgroup v-if="agentSkills.length" :label="t('workflowEditor.agentSkills')">
            <option v-for="item in agentSkills" :key="item.slug" :value="item.slug">{{ item.name }}</option>
          </optgroup>
          <optgroup v-if="otherSkills.length" :label="t('workflowEditor.otherSkills')">
            <option v-for="item in otherSkills" :key="item.slug" :value="item.slug">{{ item.name }}</option>
          </optgroup>
        </select>
        <p v-if="skill" class="muted mt-1 text-xs">{{ skill.description }}</p>
      </div>
      <div>
        <label class="label" for="step-task">{{ t('workflowEditor.fields.task') }}</label>
        <textarea id="step-task" :ref="(el) => (fields.task = el as HTMLTextAreaElement)" v-model="step.task" class="input" rows="6" :placeholder="t('workflowEditor.placeholders.task')" />
        <div v-if="usableParams.length" class="mt-1 flex flex-wrap items-center gap-1">
          <span class="muted text-[11px]">{{ t('workflowEditor.insertParam') }}</span>
          <button v-for="param in usableParams" :key="param.uid" type="button" class="badge hover:!bg-brand-500/15" dir="ltr" @click="insertParam(step, 'task', 'task', param.key)">{{ marker(param.key) }}</button>
        </div>
        <p class="muted mt-1 text-xs">{{ stepIndex > 0 ? t('workflowEditor.contextHint') : t('workflowEditor.firstStepHint') }}</p>
      </div>
      <div><label class="label" for="step-expected">{{ t('workflowEditor.fields.expected') }}</label><textarea id="step-expected" v-model="step.expected" class="input" rows="2" :placeholder="t('workflowEditor.placeholders.expected')" /></div>
      <div><label class="label" for="step-why">{{ t('workflowEditor.fields.why') }}</label><input id="step-why" v-model="step.why" class="input" :placeholder="t('workflowEditor.placeholders.why')"></div>

      <!-- Contrôle de l'exécution : pause avant l'étape, condition -->
      <section class="space-y-3 border-t pt-4" style="border-color: var(--border)">
        <h4 class="flex items-center gap-2 text-sm font-semibold"><GitBranch class="size-4 text-violet-500" /> {{ t('workflowEditor.control.title') }}</h4>
        <div>
          <label class="flex items-start gap-2 text-sm" :class="stepIndex === 0 ? 'opacity-60' : ''">
            <input v-model="step.gate" type="checkbox" class="mt-0.5" :disabled="stepIndex === 0">
            <span>
              <span class="flex items-center gap-1.5"><UserCheck class="size-3.5 text-amber-500" /> {{ t('workflowEditor.control.gate') }}</span>
              <span class="muted mt-0.5 block text-xs">{{ stepIndex === 0 ? t('workflowEditor.control.gateFirst') : t('workflowEditor.control.gateHint') }}</span>
            </span>
          </label>
        </div>
        <div>
          <label class="label" for="step-when">{{ t('workflowEditor.control.run') }}</label>
          <select id="step-when" v-model="step.when.type" class="input">
            <option value="">{{ t('workflowEditor.control.modes.always') }}</option>
            <option value="param">{{ t('workflowEditor.control.modes.param') }}</option>
            <option value="result" :disabled="stepIndex === 0">{{ t('workflowEditor.control.modes.result') }}</option>
          </select>
          <p v-if="stepIndex === 0 && !step.when.type" class="muted mt-1 text-xs">{{ t('workflowEditor.control.resultFirst') }}</p>
        </div>
        <template v-if="step.when.type === 'param'">
          <p v-if="!usableParams.length" class="rounded-lg bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">{{ t('workflowEditor.control.noParams') }}</p>
          <div v-else class="grid gap-2 sm:grid-cols-2">
            <div>
              <label class="label" for="step-when-param">{{ t('workflowEditor.control.param') }}</label>
              <select id="step-when-param" v-model="step.when.param" class="input">
                <option value="" disabled>—</option>
                <option v-for="param in usableParams" :key="param.uid" :value="param.key">{{ param.label || param.key }}</option>
              </select>
            </div>
            <div>
              <label class="label" for="step-when-op">{{ t('workflowEditor.control.op') }}</label>
              <select id="step-when-op" v-model="step.when.op" class="input">
                <option v-for="op in ['filled', 'empty', 'equals']" :key="op" :value="op">{{ t(`workflowEditor.control.ops.${op}`) }}</option>
              </select>
            </div>
            <div v-if="step.when.op === 'equals'" class="sm:col-span-2">
              <label class="label" for="step-when-value">{{ t('workflowEditor.control.value') }}</label>
              <input id="step-when-value" v-model="step.when.value" class="input" :placeholder="t('workflowEditor.control.valuePlaceholder')">
            </div>
          </div>
          <p class="muted text-xs">{{ t('workflowEditor.control.paramHint') }}</p>
        </template>
        <template v-else-if="step.when.type === 'result'">
          <div>
            <label class="label" for="step-when-text">{{ t('workflowEditor.control.text') }}</label>
            <textarea id="step-when-text" v-model="step.when.text" class="input" rows="2" :placeholder="t('workflowEditor.control.textPlaceholder')" />
          </div>
          <p class="muted text-xs">{{ t('workflowEditor.control.resultHint') }}</p>
        </template>
      </section>
    </template>

    <!-- Livrables -->
    <template v-else-if="selected === 'deliverables'">
      <h3 class="text-sm font-semibold">{{ t('workflowEditor.nodes.deliverables') }}</h3>
      <p class="muted text-xs">{{ t('workflowEditor.deliverablesHint') }}</p>
      <div v-for="(_, index) in draft.deliverables" :key="index" class="flex items-center gap-2">
        <input v-model="draft.deliverables[index]" class="input flex-1" :aria-label="t('workflowEditor.deliverableN', { n: Number(index) + 1 })" :placeholder="t('workflowEditor.placeholders.deliverable')">
        <button type="button" class="btn btn-ghost !p-1.5" :aria-label="t('actions.delete')" @click="draft.deliverables.splice(index, 1)"><X class="size-4" /></button>
      </div>
      <button type="button" class="btn !py-1 text-xs" @click="draft.deliverables.push('')"><Plus class="size-3.5" /> {{ t('workflowEditor.addDeliverable') }}</button>
    </template>

    <!-- Déclenchement -->
    <template v-else-if="selected === 'triggers'">
      <h3 class="text-sm font-semibold">{{ t('workflowEditor.nodes.trigger') }}</h3>
      <p class="muted text-xs">{{ t('workflowEditor.triggersHint') }}</p>
      <p v-if="!workflowId" class="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{{ t('workflowEditor.saveFirst') }}</p>
      <template v-else>
        <div v-for="hook in hooks" :key="hook.id" class="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm" style="border-color: var(--border)">
          <Zap class="size-4 shrink-0" :class="hook.enabled ? 'text-brand-500' : 'muted'" />
          <span class="min-w-0 flex-1">
            {{ hookEventLabel(hook.event) }}
            <span v-if="hook.params?.autoApprove" class="badge ms-1 !bg-amber-500/15 !text-amber-700">{{ t('automation.autoLaunch') }}</span>
          </span>
          <label class="flex items-center gap-1 text-xs"><input :disabled="!can('manager')" type="checkbox" :checked="hook.enabled" @change="toggleHook(hook)"> {{ t('status.enabled') }}</label>
          <button v-if="hook.origin === 'custom'" v-show="can('manager')" type="button" class="btn btn-ghost !p-1" :aria-label="t('actions.delete')" @click="removeHook(hook)"><Trash2 class="size-3.5" /></button>
        </div>
        <div class="space-y-2 rounded-lg p-3" style="background: var(--surface-2)">
          <label class="label" for="trigger-event">{{ t('workflowEditor.addTrigger') }}</label>
          <select id="trigger-event" v-model="newTrigger.event" class="input">
            <option v-for="id in events" :key="id" :value="id">{{ hookEventLabel(id) }}</option>
          </select>
          <label class="flex items-start gap-2 text-xs"><input v-model="newTrigger.autoApprove" type="checkbox" class="mt-0.5"> <span>{{ t('automation.autoApprove') }} <span class="muted block">{{ t('automation.autoApproveHint') }}</span></span></label>
          <button v-if="can('manager')" type="button" class="btn !py-1 text-xs" @click="addTrigger"><Plus class="size-3.5" /> {{ t('actions.add') }}</button>
        </div>
      </template>
    </template>
  </div>
</template>
