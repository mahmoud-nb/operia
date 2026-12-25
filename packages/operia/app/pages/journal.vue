<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

// Journal d'activités : travaux réalisés, décisions prises, agent, compétence, modèle,
// tokens consommés et estimation du coût. Le suivi en direct est dans activity.vue.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const route = useRoute()

const TABS = ['runs', 'costs', 'decisions']
const requested = () => (TABS.includes(String(route.query.tab)) ? String(route.query.tab) : 'runs')
const tab = ref(requested())
watch(() => route.query.tab, (value) => {
  if (value) tab.value = requested()
})

const days = ref(30)
const data = ref<any>(null)
const runId = ref<string | null>(null)
const decision = ref<any>(null)

const tabs = computed(() => [
  { id: 'runs', label: t('journal.tabs.runs'), count: data.value?.runs.length },
  { id: 'costs', label: t('journal.tabs.costs') },
  { id: 'decisions', label: t('journal.tabs.decisions'), count: data.value?.decisions.length },
])
const agentName = (slug: string) => data.value?.agents.find((a: any) => a.slug === slug)?.name ?? slug
const blocks = computed(() => [
  { title: t('journal.byAgent'), rows: data.value.byAgent as any[], label: (key: string) => agentName(key) },
  { title: t('journal.byModel'), rows: data.value.byModel as any[], label: (key: string) => key },
])
const missionTitle = (id: string | null) => data.value?.missions.find((m: any) => m.id === id)?.title ?? ''
const share = (cost: number, tokens: number) => {
  const totalCost = data.value.totals.cost
  const totalTokens = data.value.totals.inputTokens + data.value.totals.outputTokens
  return totalCost > 0 ? (cost / totalCost) * 100 : totalTokens > 0 ? (tokens / totalTokens) * 100 : 0
}

async function load() {
  if (!currentId.value) return
  data.value = await api('/journal', { query: { days: days.value } })
}

async function saveDecision() {
  await api('/decisions', { method: 'POST', body: decision.value })
  decision.value = null
  toast(t('journal.decisionSaved'), 'success')
  await load()
}

onMounted(load)
watch([currentId, days], load)
useLive(['run.started', 'run.finished', 'decision.'], load, 800)
</script>

<template>
  <div v-if="data">
    <PageHeader :title="t('nav.journal')" :subtitle="t('journal.subtitle')">
      <label class="sr-only" for="journal-period">{{ t('journal.period') }}</label>
      <select id="journal-period" v-model.number="days" class="input !w-auto">
        <option :value="7">{{ t('journal.days', { n: 7 }) }}</option>
        <option :value="30">{{ t('journal.days', { n: 30 }) }}</option>
        <option :value="90">{{ t('journal.days', { n: 90 }) }}</option>
        <option :value="3650">{{ t('journal.sinceStart') }}</option>
      </select>
    </PageHeader>

    <div class="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div class="card p-3"><p class="muted text-xs">{{ t('journal.runCount') }}</p><p class="text-lg font-semibold">{{ data.totals.runs }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('journal.inputTokens') }}</p><p class="text-lg font-semibold">{{ formatTokens(data.totals.inputTokens) }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('journal.outputTokens') }}</p><p class="text-lg font-semibold">{{ formatTokens(data.totals.outputTokens) }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('journal.estimatedCost') }}</p><p class="text-lg font-semibold">{{ formatCost(data.totals.cost) }}</p></div>
    </div>

    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'runs'">
      <EmptyState v-if="!data.runs.length" :title="t('journal.noRun')" />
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
            <tr v-for="run in data.runs" :key="run.id" class="row-sep cursor-pointer hover:bg-[var(--surface-2)]" tabindex="0" @click="runId = run.id" @keydown.enter="runId = run.id">
              <td class="muted px-4 py-2 whitespace-nowrap">{{ formatDate(run.startedAt) }}</td>
              <td class="px-4 py-2 font-medium whitespace-nowrap">{{ agentName(run.agentSlug) }}<span class="muted block text-xs font-normal 2xl:hidden">{{ run.model }}</span></td>
              <td class="max-w-xs px-4 py-2">
                <span class="block truncate">{{ purposeLabel(run.purpose) }}<span v-if="run.skillSlug" class="muted 2xl:hidden"> · {{ skillLabel(run.skillSlug) }}</span></span>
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
      <BudgetCard />
      <ProviderBalances v-if="can('admin')" class="mb-5" />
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

    <template v-else>
      <div class="mb-3 flex justify-end">
        <button v-if="can('contributor')" class="btn btn-primary" @click="decision = { title: '', context: '', decision: '', rationale: '' }"><Plus class="size-4" /> {{ t('journal.recordDecision') }}</button>
      </div>
      <EmptyState v-if="!data.decisions.length" :title="t('journal.noDecision')" :text="t('journal.noDecisionText')" />
      <div class="space-y-3">
        <article v-for="item in data.decisions" :key="item.id" class="card p-4">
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
