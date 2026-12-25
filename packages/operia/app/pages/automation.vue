<script setup lang="ts">
import { Pencil, Play, Plus, Sparkles, Trash2, Zap } from 'lucide-vue-next'
import { intlLocale, keyOf } from '~/i18n'

// Routines (enchaînements qui reviennent), règles (« hooks » : événement → action, sans LLM)
// et modèles de mission (« workflows »).
const { api, currentId, toast } = useApp()
const { t, locale } = useI18n()
const { confirm } = useConfirm()
const { openPanel } = useOrchestratorPanel()

const route = useRoute()
const tab = ref(String(route.query.tab ?? 'routines'))
watch(() => route.query.tab, (value) => {
  if (value) tab.value = String(value)
})
// Nouveau workflow : vierge, ou rédigé par l'orchestrateur à partir d'une description.
const describing = ref<{ text: string, busy: boolean } | null>(null)
const pendingDraft = useState<any>('workflow.draft', () => null)
const data = ref<any>({ hooks: [], events: {}, actions: {}, log: [] })
const workflows = ref<any[]>([])
const creating = ref<any>(null)
const launching = ref<any>(null)
const params = ref<Record<string, string>>({})

const tabs = computed(() => [
  { id: 'routines', label: t('automation.tabs.routines') },
  { id: 'hooks', label: t('automation.tabs.hooks'), count: data.value.hooks.length },
  { id: 'workflows', label: t('automation.tabs.workflows'), count: workflows.value.length },
  { id: 'log', label: t('automation.tabs.log') },
])
// Jours de la semaine dans la langue de l'interface (1 = lundi … 7 = dimanche).
const DAYS = computed(() => {
  void locale.value
  return Array.from({ length: 7 }, (_, i) => new Date(2024, 0, i + 1).toLocaleDateString(intlLocale(), { weekday: 'long' }))
})
const eventIds = computed(() => Object.keys(data.value.events ?? {}))
const actionIds = computed(() => Object.keys(data.value.actions ?? {}))

async function load() {
  if (!currentId.value) return
  const [hooks, list] = await Promise.all([api('/hooks'), api('/workflows', { query: { all: '1' } })])
  data.value = hooks
  workflows.value = list
}

async function toggle(hook: any) {
  await api(`/hooks/${hook.id}`, { method: 'PATCH', body: { enabled: !hook.enabled } })
  await load()
}

async function schedule(hook: any, key: 'day' | 'hour', value: string) {
  await api(`/hooks/${hook.id}`, { method: 'PATCH', body: { params: { ...hook.params, [key]: Number(value) } } })
  await load()
}

async function create() {
  const hook = creating.value
  const body: any = { event: hook.event, action: hook.action, params: {} }
  if (hook.action === 'workflow.propose') body.params = { workflow: hook.workflow, autoApprove: hook.autoApprove }
  if (hook.action === 'insight.create') body.params = { title: hook.title, detail: hook.detail, kind: 'opportunity' }
  if (hook.event.startsWith('schedule.')) Object.assign(body.params, { day: 1, hour: 8 })
  await api('/hooks', { method: 'POST', body })
  creating.value = null
  toast(t('automation.created'), 'success')
  await load()
}

async function draftWorkflow() {
  const state = describing.value!
  state.busy = true
  try {
    const result = await api('/workflows/draft', { method: 'POST', body: { description: state.text } })
    pendingDraft.value = result.workflow
    describing.value = null
    navigateTo('/workflows/new')
  }
  finally {
    if (describing.value) describing.value.busy = false
  }
}

async function setVisible(workflow: any, enabled: boolean) {
  await api(`/workflows/${workflow.id}`, { method: 'PATCH', body: { enabled } })
  await load()
}

async function remove(hook: any) {
  if (!(await confirm({ title: t('confirms.hook.title', { name: hook.name }), text: t('confirms.hook.text'), label: t('confirms.hook.label'), danger: true }))) return
  await api(`/hooks/${hook.id}`, { method: 'DELETE' })
  await load()
}

function prepare(workflow: any) {
  params.value = Object.fromEntries(workflow.params.map((p: any) => [p.key, '']))
  launching.value = workflow
}

async function launch() {
  await api(`/workflows/${launching.value.id}/start`, { method: 'POST', body: { params: params.value } })
  launching.value = null
  toast(t('chat.planProposed'), 'success')
  navigateTo('/chat')
}

const workflowTitle = (id: string) => clean(workflows.value.find(w => w.id === id)?.title ?? id)
const clean = (title: string) => title.replace(/\s*:?\s*\{\{.*?\}\}/g, '')

onMounted(load)
watch(currentId, load)
useLive(['hook.'], load, 800)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.automation')" :subtitle="t('automation.subtitle')">
      <template v-if="tab === 'routines'">
        <button v-if="can('contributor')" class="btn" @click="openPanel('chat', t('routines.askPrompt'))"><Sparkles class="size-4" /> {{ t('workflowEditor.describeAction') }}</button>
        <NuxtLink v-if="can('manager')" to="/routines/new" class="btn btn-primary"><Plus class="size-4" /> {{ t('routines.create') }}</NuxtLink>
      </template>
      <button v-else-if="tab === 'hooks'" v-show="can('manager')" class="btn btn-primary" @click="creating = { event: 'mission.completed', action: 'advisor.scan', workflow: workflows[0]?.id, autoApprove: false, title: '', detail: '' }"><Plus class="size-4" /> {{ t('automation.newHook') }}</button>
      <template v-else-if="tab === 'workflows'">
        <button v-if="can('manager')" class="btn" @click="describing = { text: '', busy: false }"><Sparkles class="size-4" /> {{ t('workflowEditor.describeAction') }}</button>
        <NuxtLink v-if="can('manager')" to="/workflows/new" class="btn btn-primary"><Plus class="size-4" /> {{ t('workflowEditor.newWorkflow') }}</NuxtLink>
      </template>
    </PageHeader>
    <Tabs v-model="tab" :tabs="tabs" />

    <RoutinesPanel v-if="tab === 'routines'" />

    <template v-else-if="tab === 'hooks'">
      <div class="space-y-2">
        <div v-for="hook in data.hooks" :key="hook.id" class="card flex flex-wrap items-start gap-3 p-4" :class="hook.enabled ? '' : 'opacity-60'">
          <Zap class="mt-0.5 size-4 shrink-0" :class="hook.enabled ? 'text-brand-500' : 'muted'" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{{ hook.name }}</p>
            <p class="muted text-sm">{{ hook.description }}</p>
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span class="badge">{{ t('automation.when', { event: hookEventLabel(hook.event) }) }}</span>
              <span class="muted rtl:rotate-180">→</span>
              <span class="badge">{{ hookActionLabel(hook.action) }}</span>
              <span v-if="hook.params?.workflow" class="badge">{{ workflowTitle(hook.params.workflow) }}</span>
              <span v-if="hook.params?.autoApprove" class="badge !bg-amber-500/15 !text-amber-700">{{ t('automation.autoLaunch') }}</span>
              <template v-if="hook.event.startsWith('schedule.')">
                <label v-if="hook.event === 'schedule.weekly'" class="muted flex items-center gap-1">{{ t('automation.day') }}
                  <select :disabled="!can('manager')" class="input !w-auto !py-0.5 text-xs" :value="hook.params.day ?? 1" @change="schedule(hook, 'day', ($event.target as HTMLSelectElement).value)">
                    <option v-for="n in 7" :key="n" :value="n">{{ DAYS[n - 1] }}</option>
                  </select>
                </label>
                <label class="muted flex items-center gap-1">{{ t('automation.hour') }}
                  <select :disabled="!can('manager')" class="input !w-auto !py-0.5 text-xs" :value="hook.params.hour ?? 8" @change="schedule(hook, 'hour', ($event.target as HTMLSelectElement).value)">
                    <option v-for="n in 24" :key="n" :value="n - 1">{{ String(n - 1).padStart(2, '0') }}:00</option>
                  </select>
                </label>
              </template>
              <span class="muted ms-1">{{ t('automation.triggers', { n: hook.runs }) }}<template v-if="hook.lastRunAt"> · {{ t('automation.lastRun', { time: timeAgo(hook.lastRunAt) }) }}</template></span>
            </div>
          </div>
          <label class="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm"><input :disabled="!can('manager')" type="checkbox" :checked="hook.enabled" @change="toggle(hook)"> {{ t('status.enabled') }}</label>
          <button v-if="hook.origin === 'custom'" v-show="can('manager')" class="btn btn-ghost !p-1.5" :aria-label="t('actions.delete')" @click="remove(hook)"><Trash2 class="size-4" /></button>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'workflows'">
      <div class="grid gap-3 md:grid-cols-2">
        <div v-for="workflow in workflows" :key="workflow.id" class="card flex flex-col p-4" :class="workflow.available && workflow.enabled ? '' : 'opacity-60'">
          <div class="flex flex-wrap items-center gap-1.5">
            <p class="flex-1 text-sm font-semibold">{{ clean(workflow.title) }}</p>
            <span class="badge !text-[10px]" :class="workflow.origin === 'custom' ? '!bg-brand-500/10 !text-brand-600 dark:!text-brand-300' : workflow.origin === 'modified' ? '!bg-violet-500/10 !text-violet-600' : ''">{{ t(`workflowEditor.origin.${workflow.origin}`) }}</span>
            <span v-if="!workflow.enabled" class="badge !bg-amber-500/15 !text-[10px] !text-amber-700">{{ t('workflowEditor.hiddenBadge') }}</span>
          </div>
          <p class="muted mt-1 text-sm">{{ workflow.description }}</p>
          <ol class="mt-3 flex-1 space-y-1 text-xs">
            <li v-for="(step, index) in workflow.steps" :key="index" class="flex gap-2">
              <span class="muted">{{ Number(index) + 1 }}.</span>
              <span>{{ clean(step.title) }} <span class="muted">— {{ agentLabel(step.agent) }}{{ step.skill ? ` · ${skillLabel(step.skill)}` : '' }}</span></span>
            </li>
          </ol>
          <p v-if="workflow.hooks" class="muted mt-2 flex items-center gap-1 text-xs"><Zap class="size-3" /> {{ t('workflowEditor.hookCount', { n: workflow.hooks }, workflow.hooks) }}</p>
          <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span class="muted min-w-0 flex-1 text-xs">{{ workflow.deliverables.join(' · ') }}</span>
            <button v-if="!workflow.enabled" v-show="can('manager')" class="btn !py-1 text-xs" @click="setVisible(workflow, true)">{{ t('workflowEditor.show') }}</button>
            <NuxtLink :to="`/workflows/${workflow.id}`" class="btn shrink-0"><Pencil v-if="can('manager')" class="size-4" /> {{ can('manager') ? t('workflowEditor.edit') : t('actions.open') }}</NuxtLink>
            <button v-if="can('contributor')" class="btn shrink-0" :disabled="!workflow.available || !workflow.enabled" :title="workflow.available ? '' : t('automation.agentsMissing')" @click="prepare(workflow)"><Play class="size-4 rtl:rotate-180" /> {{ t('automation.prepare') }}</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <EmptyState v-if="!data.log.length" :title="t('automation.noTrigger')" />
      <div v-else class="card">
        <div v-for="entry in data.log" :key="entry.id" class="flex items-start gap-3 px-4 py-2.5 not-first:row-sep">
          <span class="muted w-28 shrink-0 text-xs">{{ formatDate(entry.createdAt) }}</span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ entry.payload.name }}</p>
            <p class="muted text-xs">{{ t('automation.onEvent', { event: hookEventLabel(entry.payload.on), result: entry.payload.result }) }}</p>
          </div>
          <StatusBadge :label="entry.payload.ok ? 'OK' : t('status.failed')" :tone="entry.payload.ok ? 'green' : 'red'" />
        </div>
      </div>
    </template>

    <Modal :open="Boolean(creating)" size="md" :title="t('automation.newHook')" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div>
          <label class="label" for="hook-event">{{ t('automation.eventLabel') }}</label>
          <select id="hook-event" v-model="creating.event" class="input"><option v-for="id in eventIds" :key="id" :value="id">{{ hookEventLabel(id) }}</option></select>
        </div>
        <div>
          <label class="label" for="hook-action">{{ t('automation.actionLabel') }}</label>
          <select id="hook-action" v-model="creating.action" class="input"><option v-for="id in actionIds" :key="id" :value="id">{{ hookActionLabel(id) }}</option></select>
          <p class="muted mt-1 text-xs">{{ t(`hookActions.${keyOf(creating.action)}.description`) }}</p>
        </div>
        <template v-if="creating.action === 'workflow.propose'">
          <div>
            <label class="label" for="hook-workflow">{{ t('automation.tabs.workflows') }}</label>
            <select id="hook-workflow" v-model="creating.workflow" class="input"><option v-for="workflow in workflows" :key="workflow.id" :value="workflow.id">{{ clean(workflow.title) }}</option></select>
          </div>
          <label class="flex items-start gap-2 text-sm"><input v-model="creating.autoApprove" type="checkbox" class="mt-1"> <span>{{ t('automation.autoApprove') }} <span class="muted block text-xs">{{ t('automation.autoApproveHint') }}</span></span></label>
        </template>
        <template v-if="creating.action === 'insight.create'">
          <div><label class="label" for="hook-title">{{ t('automation.adviceTitle') }}</label><input id="hook-title" v-model="creating.title" class="input" :placeholder="t('automation.variables', { vars: '{{name}}, {{title}}' })"></div>
          <div><label class="label" for="hook-detail">{{ t('automation.adviceDetail') }}</label><input id="hook-detail" v-model="creating.detail" class="input"></div>
        </template>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="create">{{ t('actions.create') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(describing)" size="md" :title="t('workflowEditor.describeTitle')" @close="describing = null">
      <div v-if="describing" class="space-y-2">
        <label class="label" for="workflow-description">{{ t('workflowEditor.describeLabel') }}</label>
        <textarea id="workflow-description" v-model="describing.text" class="input" rows="5" :placeholder="t('workflowEditor.describePlaceholder')" />
        <p class="muted text-xs">{{ t('workflowEditor.describeHint') }}</p>
      </div>
      <template #footer>
        <button class="btn" @click="describing = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="!describing || describing.busy || describing.text.trim().length < 10" @click="draftWorkflow"><Sparkles class="size-4" /> {{ describing?.busy ? t('workflowEditor.drafting') : t('workflowEditor.draft') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(launching)" size="md" :title="launching ? clean(launching.title) : ''" @close="launching = null">
      <p class="muted mb-3 text-sm">{{ launching?.description }}</p>
      <div v-for="param in launching?.params" :key="param.key" class="mb-3">
        <label class="label" :for="`param-${param.key}`">{{ param.label }}<span v-if="param.required"> *</span></label>
        <input :id="`param-${param.key}`" v-model="params[param.key]" class="input">
      </div>
      <p class="muted text-xs">{{ t('automation.planHint') }}</p>
      <template #footer>
        <button class="btn" @click="launching = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="launch">{{ t('chat.preparePlan') }}</button>
      </template>
    </Modal>
  </div>
</template>
