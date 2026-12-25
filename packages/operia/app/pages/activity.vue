<script setup lang="ts">
// Centre d'activité : ce qui tourne, ce qui a tourné, ce qui a échoué.
// Les dépenses et les décisions sont dans le journal d'activités (journal.vue).
const { api, currentId } = useApp()
const { t } = useI18n()
const route = useRoute()

const TABS = ['missions', 'runs', 'errors', 'events']
const requested = () => (TABS.includes(String(route.query.tab)) ? String(route.query.tab) : 'missions')
const tab = ref(requested())
watch(() => route.query.tab, (value) => {
  if (value) tab.value = requested()
})

const data = ref<any>({ missions: [], running: [], recent: [], failed: [], events: [], agents: [] })
const runId = ref<string | null>(null)
const filter = ref('all')

const agentName = (slug: string) => data.value.agents.find((a: any) => a.slug === slug)?.name ?? slug
const runs = computed<any[]>(() => (tab.value === 'errors' ? data.value.failed : data.value.recent))
const tabs = computed(() => [
  { id: 'missions', label: t('activity.tabs.missions'), count: data.value.missions.filter((m: any) => ['proposed', 'running', 'approved'].includes(m.status)).length },
  { id: 'runs', label: t('activity.tabs.runs'), count: data.value.running.length },
  { id: 'errors', label: t('activity.tabs.errors'), count: data.value.failed.length },
  { id: 'events', label: t('activity.tabs.events') },
])
const missions = computed(() => filter.value === 'all' ? data.value.missions : data.value.missions.filter((m: any) => m.status === filter.value))

async function load() {
  if (!currentId.value) return
  data.value = await api('/activity')
}
onMounted(load)
watch(currentId, load)
useLive(['mission.', 'task.', 'run.started', 'run.finished', 'hook.', 'approval.', 'review.'], load, 400)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.activity')" :subtitle="t('activity.subtitle')" />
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
      <EmptyState v-if="!runs.length" :title="tab === 'errors' ? t('activity.noError') : t('activity.noRun')" />
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="muted text-xs">
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.agent') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.work') }}</th>
              <th class="hidden px-4 py-2 text-start font-medium xl:table-cell">{{ t('activity.columns.model') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.duration') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.cost') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.status') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('activity.columns.when') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="run in runs" :key="run.id" class="row-sep cursor-pointer hover:bg-[var(--surface-2)]" tabindex="0" @click="runId = run.id" @keydown.enter="runId = run.id">
              <td class="px-4 py-2 font-medium whitespace-nowrap">{{ agentName(run.agentSlug) }}</td>
              <td class="max-w-xs px-4 py-2">
                <span class="block truncate">{{ purposeLabel(run.purpose) }}<span v-if="run.skillSlug" class="muted"> · {{ skillLabel(run.skillSlug) }}</span></span>
                <span v-if="run.error" class="block truncate text-xs text-red-500">{{ run.error }}</span>
                <span v-else-if="run.subject && run.subject !== purposeLabel(run.purpose)" class="muted block truncate text-xs" dir="auto">{{ run.subject }}</span>
              </td>
              <td class="muted hidden px-4 py-2 whitespace-nowrap xl:table-cell">{{ run.model }}</td>
              <td class="muted px-4 py-2 whitespace-nowrap">{{ formatDuration(run.durationMs) }}</td>
              <td class="muted px-4 py-2 whitespace-nowrap">{{ formatCost(run.cost) }}</td>
              <td class="px-4 py-2"><StatusBadge :status="run.status" /></td>
              <td class="muted px-4 py-2 whitespace-nowrap">{{ timeAgo(run.startedAt) }}</td>
            </tr>
          </tbody>
        </table>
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
  </div>
</template>
