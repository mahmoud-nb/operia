<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

// Historique et coûts : missions, travail de chaque agent, dépenses, erreurs,
// décisions prises et événements.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const route = useRoute()

const TABS = ['missions', 'runs', 'costs', 'errors', 'decisions', 'events']
const requested = () => (TABS.includes(String(route.query.tab)) ? String(route.query.tab) : 'missions')
const tab = ref(requested())
watch(() => route.query.tab, (value) => {
  if (value) tab.value = requested()
})

const data = ref<any>({ missions: [], running: [], events: [], agents: [] })
const runId = ref<string | null>(null)
const filter = ref('all')

// Journal : exécutions, coûts et décisions sur la période choisie.
const days = ref(30)
const journal = ref<any>({ runs: [], decisions: [], missions: [], byAgent: [], byModel: [], totals: { runs: 0, inputTokens: 0, outputTokens: 0, cost: 0 } })
const decision = ref<any>(null)
const PERIOD_TABS = ['runs', 'costs', 'errors']

const agentName = (slug: string) => data.value.agents.find((a: any) => a.slug === slug)?.name ?? slug
const finished = computed(() => journal.value.runs.filter((r: any) => r.status !== 'running'))
const failures = computed(() => journal.value.runs.filter((r: any) => r.status === 'failed'))
const tabs = computed(() => [
  { id: 'missions', label: t('activity.tabs.missions'), count: data.value.missions.filter((m: any) => ['proposed', 'running', 'approved'].includes(m.status)).length },
  { id: 'runs', label: t('activity.tabs.runs'), count: data.value.running.length },
  { id: 'costs', label: t('activity.tabs.costs') },
  { id: 'errors', label: t('activity.tabs.errors'), count: failures.value.length },
  { id: 'decisions', label: t('activity.tabs.decisions') },
  { id: 'events', label: t('activity.tabs.events') },
])
const missions = computed(() => filter.value === 'all' ? data.value.missions : data.value.missions.filter((m: any) => m.status === filter.value))
const blocks = computed(() => [
  { title: t('journal.byAgent'), rows: journal.value.byAgent as any[], label: (key: string) => agentName(key) },
  { title: t('journal.byModel'), rows: journal.value.byModel as any[], label: (key: string) => key },
])
const missionTitle = (id: string | null) => journal.value.missions.find((m: any) => m.id === id)?.title ?? ''
const share = (cost: number, tokens: number) => {
  const totalCost = journal.value.totals.cost
  const totalTokens = journal.value.totals.inputTokens + journal.value.totals.outputTokens
  return totalCost > 0 ? (cost / totalCost) * 100 : totalTokens > 0 ? (tokens / totalTokens) * 100 : 0
}

async function loadJournal() {
  if (!currentId.value) return
  journal.value = await api('/journal', { query: { days: days.value } })
}

async function load() {
  if (!currentId.value) return
  const [activity] = await Promise.all([api('/activity'), loadJournal()])
  data.value = activity
}

async function saveDecision() {
  await api('/decisions', { method: 'POST', body: decision.value })
  decision.value = null
  toast(t('journal.decisionSaved'), 'success')
  await loadJournal()
}

onMounted(load)
watch(currentId, load)
watch(days, loadJournal)
useLive(['mission.', 'task.', 'run.started', 'run.finished', 'hook.', 'approval.', 'decision.'], load, 400)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.activity')" :subtitle="t('activity.subtitle')">
      <template v-if="PERIOD_TABS.includes(tab)">
        <label class="sr-only" for="journal-period">{{ t('journal.period') }}</label>
        <select id="journal-period" v-model.number="days" class="input !w-auto">
          <option :value="7">{{ t('journal.days', { n: 7 }) }}</option>
          <option :value="30">{{ t('journal.days', { n: 30 }) }}</option>
          <option :value="90">{{ t('journal.days', { n: 90 }) }}</option>
          <option :value="3650">{{ t('journal.sinceStart') }}</option>
        </select>
      </template>
      <button v-else-if="tab === 'decisions'" class="btn btn-primary" @click="decision = { title: '', context: '', decision: '', rationale: '' }"><Plus class="size-4" /> {{ t('journal.recordDecision') }}</button>
    </PageHeader>
    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'missions'">
      <div class="mb-4 flex flex-wrap gap-1.5">
        <button v-for="option in ['all', 'proposed', 'running', 'done', 'failed', 'cancelled']" :key="option" class="btn !py-1 text-xs" :class="filter === option ? 'btn-primary' : ''" @click="filter = option">
          {{ option === 'all' ? t('activity.all') : statusLabel(option) }}
        </button>
      </div>
      <EmptyState v-if="!missions.length" :title="t('activity.noMission')" :text="t('activity.noMissionText')">
        <NuxtLink to="/chat" class="btn btn-primary">{{ t('dashboard.talk') }}</NuxtLink>
      </EmptyState>
      <div class="space-y-4">
        <div v-for="mission in missions" :key="mission.id">
          <p class="muted mb-1 text-xs">{{ formatDate(mission.createdAt) }}<span v-if="mission.workflow"> · {{ t('activity.workflow') }}</span></p>
          <MissionPlan :mission="mission" :agents="data.agents" @changed="load" />
          <details v-if="mission.summary" class="card mt-1 px-4 py-3">
            <summary class="cursor-pointer text-sm font-medium">{{ t('activity.summary') }}</summary>
            <Md class="mt-2" :source="mission.summary" />
          </details>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'runs' || tab === 'errors'">
      <div v-if="tab === 'runs' && data.running.length" class="mb-4 space-y-2">
        <div v-for="run in data.running" :key="run.id" class="card flex items-center gap-3 border-blue-400/50 px-4 py-3">
          <span class="size-2 animate-pulse rounded-full bg-blue-500" />
          <span class="text-sm font-medium">{{ agentName(run.agentSlug) }}</span>
          <span class="muted truncate text-sm">{{ purposeLabel(run.purpose) }} · {{ run.model }}</span>
          <span class="muted ms-auto text-xs">{{ t('time.since', { time: timeAgo(run.startedAt) }) }}</span>
        </div>
      </div>
      <EmptyState v-if="!(tab === 'errors' ? failures : finished).length" :title="tab === 'errors' ? t('activity.noError') : t('journal.noRun')" />
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="muted text-xs">
              <th class="px-4 py-2 text-start font-medium">{{ t('journal.columns.date') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.agent') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('journal.columns.work') }}</th>
              <th class="hidden px-4 py-2 text-start font-medium 2xl:table-cell">{{ t('journal.columns.skill') }}</th>
              <th class="hidden px-4 py-2 text-start font-medium 2xl:table-cell">{{ t('activity.columns.model') }}</th>
              <th class="px-4 py-2 text-end font-medium">{{ t('journal.columns.tokens') }}</th>
              <th class="px-4 py-2 text-end font-medium">{{ t('activity.columns.cost') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('journal.columns.rating') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.status') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="run in (tab === 'errors' ? failures : finished)" :key="run.id" class="row-sep cursor-pointer hover:bg-[var(--surface-2)]" tabindex="0" @click="runId = run.id" @keydown.enter="runId = run.id">
              <td class="muted px-4 py-2 whitespace-nowrap">{{ formatDate(run.startedAt) }}</td>
              <td class="px-4 py-2 font-medium whitespace-nowrap">{{ agentName(run.agentSlug) }}</td>
              <td class="max-w-xs px-4 py-2">
                <span class="block truncate">{{ purposeLabel(run.purpose) }}</span>
                <span v-if="run.error" class="block truncate text-xs text-red-500">{{ run.error }}</span>
                <span v-else-if="run.subject || missionTitle(run.missionId)" class="muted block truncate text-xs" dir="auto">{{ run.subject || missionTitle(run.missionId) }}</span>
              </td>
              <td class="muted hidden px-4 py-2 whitespace-nowrap 2xl:table-cell">{{ run.skillSlug ? skillLabel(run.skillSlug) : '—' }}</td>
              <td class="muted hidden px-4 py-2 whitespace-nowrap 2xl:table-cell">{{ run.model }}</td>
              <td class="muted px-4 py-2 text-end whitespace-nowrap" dir="ltr">{{ formatTokens(run.inputTokens) }} / {{ formatTokens(run.outputTokens) }}</td>
              <td class="px-4 py-2 text-end whitespace-nowrap">{{ formatCost(run.cost) }}</td>
              <td class="px-4 py-2 whitespace-nowrap text-amber-500">{{ run.rating ?? run.autoScore ? `★ ${run.rating ?? run.autoScore}` : '' }}</td>
              <td class="px-4 py-2"><StatusBadge :status="run.status" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <template v-else-if="tab === 'costs'">
      <div class="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div class="card p-3"><p class="muted text-xs">{{ t('journal.runCount') }}</p><p class="text-lg font-semibold">{{ journal.totals.runs }}</p></div>
        <div class="card p-3"><p class="muted text-xs">{{ t('journal.inputTokens') }}</p><p class="text-lg font-semibold">{{ formatTokens(journal.totals.inputTokens) }}</p></div>
        <div class="card p-3"><p class="muted text-xs">{{ t('journal.outputTokens') }}</p><p class="text-lg font-semibold">{{ formatTokens(journal.totals.outputTokens) }}</p></div>
        <div class="card p-3"><p class="muted text-xs">{{ t('journal.estimatedCost') }}</p><p class="text-lg font-semibold">{{ formatCost(journal.totals.cost) }}</p></div>
      </div>
      <div class="grid gap-5 lg:grid-cols-2">
        <section v-for="block in blocks" :key="block.title" class="card p-4">
          <h2 class="mb-3 text-sm font-semibold">{{ block.title }}</h2>
          <p v-if="!block.rows.length" class="muted text-sm">{{ t('journal.noData') }}</p>
          <div v-for="row in block.rows" :key="row.key" class="mb-3 last:mb-0">
            <div class="flex items-baseline justify-between gap-2 text-sm">
              <span class="truncate font-medium">{{ block.label(row.key) }}</span>
              <span class="muted shrink-0 text-xs">{{ t('journal.rowStats', { runs: row.runs, tokens: formatTokens(row.tokens) }) }} · <strong>{{ formatCost(row.cost) }}</strong></span>
            </div>
            <div class="mt-1 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
              <div class="h-full rounded-full bg-brand-500" :style="{ width: `${share(row.cost, row.tokens)}%` }" />
            </div>
          </div>
        </section>
      </div>
      <p class="muted mt-3 text-xs">{{ t('journal.costsHint') }}</p>
    </template>

    <template v-else-if="tab === 'decisions'">
      <EmptyState v-if="!journal.decisions.length" :title="t('journal.noDecision')" :text="t('journal.noDecisionText')" />
      <div class="space-y-3">
        <article v-for="item in journal.decisions" :key="item.id" class="card p-4">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">{{ item.title }}</h3>
            <span class="muted shrink-0 text-xs">{{ originLabel(item.madeBy) }} · {{ formatDate(item.createdAt) }}</span>
          </div>
          <p v-if="item.context" class="muted mt-1 text-xs">{{ t('journal.contextLine', { context: item.context }) }}</p>
          <p class="mt-1 text-sm">{{ item.decision }}</p>
          <p v-if="item.rationale" class="muted mt-1 text-sm">{{ t('journal.whyLine', { why: item.rationale }) }}</p>
        </article>
      </div>
    </template>

    <template v-else>
      <div class="card">
        <div v-for="event in data.events" :key="event.id" class="flex items-start gap-3 px-4 py-2.5 not-first:row-sep">
          <span class="muted w-28 shrink-0 text-xs">{{ formatDate(event.createdAt) }}</span>
          <span class="min-w-0 flex-1">
            <span class="text-sm font-medium">{{ eventLabel(event.type) }}</span>
            <span class="muted ms-2 text-xs">{{ event.payload.title ?? event.payload.name ?? (typeof event.payload.result === 'string' ? event.payload.result : '') }}</span>
          </span>
          <span class="badge shrink-0">{{ originLabel(event.actor) }}</span>
        </div>
      </div>
    </template>

    <RunDetail :run-id="runId" @close="runId = null" @changed="load" />

    <Modal :open="Boolean(decision)" size="md" :title="t('journal.recordDecision')" @close="decision = null">
      <div v-if="decision" class="space-y-3">
        <div><label class="label" for="decision-title">{{ t('tasks.fields.title') }}</label><input id="decision-title" v-model="decision.title" class="input"></div>
        <div><label class="label" for="decision-context">{{ t('journal.fields.context') }}</label><input id="decision-context" v-model="decision.context" class="input"></div>
        <div><label class="label" for="decision-decision">{{ t('journal.fields.decision') }}</label><textarea id="decision-decision" v-model="decision.decision" class="input" rows="3" /></div>
        <div><label class="label" for="decision-rationale">{{ t('journal.fields.rationale') }}</label><textarea id="decision-rationale" v-model="decision.rationale" class="input" rows="2" /></div>
      </div>
      <template #footer>
        <button class="btn" @click="decision = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="!decision?.title.trim()" @click="saveDecision">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
</template>
