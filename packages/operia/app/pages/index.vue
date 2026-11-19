<script setup lang="ts">
import { ArrowRight, Check, MessageSquare, Play } from 'lucide-vue-next'

const { api, currentId, toast } = useApp()
const { t } = useI18n()
const data = ref<any>(null)
const busyTask = ref('')

// ── Plan de travail ──
const HORIZONS = ['now', 'next', 'later']
const agentName = (slug: string) => (slug ? data.value?.agents.find((a: any) => a.slug === slug)?.name ?? slug : t('app.you'))
const planProgress = computed(() => {
  const total = (data.value?.plan.doneCount ?? 0) + (data.value?.plan.openCount ?? 0)
  return total ? Math.round((data.value.plan.doneCount / total) * 100) : 0
})
const planGroups = computed(() => {
  const plan = data.value?.plan
  if (!plan) return []
  const groups = HORIZONS
    .map(id => ({ id, label: t(`horizons.${id}.label`), tasks: plan.open.filter((task: any) => (task.horizon || 'next') === id) }))
    .filter(g => g.tasks.length)
  if (plan.done.length) groups.push({ id: 'done', label: t('dashboard.plan.recentlyDone'), tasks: plan.done })
  return groups
})

/** Date affichée : réalisation pour une tâche faite, sinon échéance prévue. */
function dateOf(task: any): { text: string, late: boolean } {
  if (task.status === 'done') return { text: task.completedAt ? t('dashboard.plan.doneOn', { date: formatDay(task.completedAt) }) : t('dashboard.plan.doneShort'), late: false }
  if (!task.dueDate) return { text: '—', late: false }
  const late = new Date(task.dueDate).getTime() < Date.now() - 86_400_000
  return { text: late ? t('dashboard.plan.late', { date: formatDay(task.dueDate) }) : formatDay(task.dueDate), late }
}

async function setDone(task: any, done: boolean) {
  busyTask.value = task.id
  try {
    await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status: done ? 'done' : 'todo' } })
    await load()
  }
  finally {
    busyTask.value = ''
  }
}

async function run(task: any) {
  busyTask.value = task.id
  try {
    await api(`/tasks/${task.id}/run`, { method: 'POST' })
    toast(t('dashboard.plan.started', { agent: agentName(task.agentSlug) }), 'success')
    await load()
  }
  finally {
    busyTask.value = ''
  }
}

async function load() {
  if (!currentId.value) return
  data.value = await api('/dashboard')
}
onMounted(load)
watch(currentId, load)
useLive(['mission.', 'task.', 'approval.', 'insights.', 'memory.', 'entity.', 'business.', 'roadmap.', 'question.'], load, 600)

const tone = (score: number) => (score >= 80 ? 'text-emerald-500' : score >= 50 ? 'text-amber-500' : 'text-red-500')
</script>

<template>
  <div v-if="data">
    <PageHeader :title="data.business.name" :subtitle="data.business.tagline || data.business.activity">
      <NuxtLink to="/chat" class="btn btn-primary"><MessageSquare class="size-4" /> {{ t('dashboard.talk') }}</NuxtLink>
    </PageHeader>

    <NuxtLink v-if="data.business.status !== 'active'" to="/onboarding" class="mb-5 flex items-center justify-between rounded-xl bg-amber-500/15 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
      <span><strong>{{ t('dashboard.onboarding') }}</strong> {{ t('dashboard.onboardingHint') }}</span>
      <ArrowRight class="size-4 rtl:rotate-180" />
    </NuxtLink>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <NuxtLink to="/memory" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">{{ t('dashboard.completeness') }}</p>
        <p class="mt-1 text-2xl font-semibold" :class="tone(data.completeness.score)">{{ data.completeness.score }} %</p>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
          <div class="h-full rounded-full bg-brand-500" :style="{ width: `${data.completeness.score}%` }" />
        </div>
        <p class="muted mt-2 text-xs">{{ t('dashboard.openQuestions', { n: data.counts.questions }, data.counts.questions) }}</p>
      </NuxtLink>
      <NuxtLink to="/approvals" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">{{ t('dashboard.pendingApprovals') }}</p>
        <p class="mt-1 text-2xl font-semibold">{{ data.counts.approvals }}</p>
        <p class="muted mt-2 text-xs">{{ t('dashboard.pendingApprovalsHint') }}</p>
      </NuxtLink>
      <NuxtLink to="/tasks" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">{{ t('dashboard.openTasks') }}</p>
        <p class="mt-1 text-2xl font-semibold">{{ data.counts.tasks }}</p>
        <p class="muted mt-2 text-xs">{{ t('dashboard.activeAgents', { n: data.counts.agents }, data.counts.agents) }}</p>
      </NuxtLink>
      <NuxtLink to="/journal" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">{{ t('dashboard.weekCost') }}</p>
        <p class="mt-1 text-2xl font-semibold">{{ formatCost(data.week.cost) }}</p>
        <p class="muted mt-2 text-xs">{{ t('dashboard.weekRuns', { n: data.week.runs, tokens: formatTokens(data.week.tokens) }, data.week.runs) }}</p>
      </NuxtLink>
    </div>

    <div class="mt-5 grid gap-5 lg:grid-cols-3">
      <div class="space-y-5 lg:col-span-2">
        <!-- Plan de travail : la liste des chantiers, avec statut, date et responsable -->
        <section class="card @container">
          <div class="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
            <h2 class="text-sm font-semibold">{{ t('dashboard.plan.title') }}</h2>
            <NuxtLink to="/tasks" class="muted text-xs hover:underline">{{ t('dashboard.plan.openRoadmap') }}</NuxtLink>
          </div>
          <div class="px-4 pt-2 pb-3">
            <div class="h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
              <div class="h-full rounded-full bg-emerald-500 transition-all" :style="{ width: `${planProgress}%` }" />
            </div>
            <p class="muted mt-1.5 text-xs">{{ t('dashboard.plan.progress', { done: data.plan.doneCount, total: data.plan.doneCount + data.plan.openCount }) }}</p>
          </div>

          <p v-if="!data.plan.openCount && !data.plan.doneCount" class="muted row-sep px-4 py-4 text-sm">
            {{ t('dashboard.plan.empty') }}
          </p>

          <div v-else class="row-sep hidden grid-cols-[1.5rem_minmax(0,1fr)_9.5rem_6rem_8.5rem] items-center gap-3 px-4 py-1.5 text-[11px] font-medium @2xl:grid" style="background: var(--surface-2); color: var(--muted)">
            <span />
            <span>{{ t('dashboard.plan.task') }}</span>
            <span>{{ t('dashboard.plan.owner') }}</span>
            <span>{{ t('dashboard.plan.status') }}</span>
            <span>{{ t('dashboard.plan.due') }}</span>
          </div>

          <template v-for="group in planGroups" :key="group.id">
            <p class="row-sep px-4 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide uppercase" style="color: var(--muted)">{{ group.label }}</p>
            <div
              v-for="task in group.tasks"
              :key="task.id"
              class="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-2 @2xl:grid-cols-[1.5rem_minmax(0,1fr)_9.5rem_6rem_8.5rem]"
            >
              <button
                v-if="task.status === 'done'"
                class="flex size-5 items-center justify-center rounded-full bg-emerald-500 text-white"
                :disabled="Boolean(task.agentSlug)"
                :title="task.agentSlug ? t('status.done') : t('dashboard.plan.reopen')"
                :aria-label="t('dashboard.plan.doneLabel', { task: task.title })"
                @click="setDone(task, false)"
              >
                <Check class="size-3.5" />
              </button>
              <span v-else-if="task.status === 'in_progress'" class="flex size-5 items-center justify-center" :title="t('status.in_progress')">
                <span class="size-2.5 animate-pulse rounded-full bg-blue-500" />
              </span>
              <button
                v-else-if="task.agentSlug"
                class="flex size-5 items-center justify-center rounded-full border text-brand-600 transition hover:bg-brand-500/10 dark:text-brand-300"
                style="border-color: var(--border)"
                :title="t('dashboard.plan.launchTitle', { agent: agentName(task.agentSlug) })"
                :aria-label="t('dashboard.plan.launchLabel', { task: task.title })"
                :disabled="busyTask === task.id"
                @click="run(task)"
              >
                <Play class="size-3 rtl:rotate-180" />
              </button>
              <button
                v-else
                class="size-5 rounded-full border-2 transition hover:border-emerald-500"
                style="border-color: var(--border)"
                :title="t('dashboard.plan.markDone')"
                :aria-label="t('dashboard.plan.markDoneLabel', { task: task.title })"
                :disabled="busyTask === task.id"
                @click="setDone(task, true)"
              />

              <span class="flex min-w-0 items-center gap-2">
                <NuxtLink to="/tasks" class="min-w-0 truncate text-sm hover:underline" :class="task.status === 'done' ? 'muted line-through' : ''" :title="task.title">{{ task.title }}</NuxtLink>
                <span v-if="task.priority === 1 && task.status !== 'done'" class="shrink-0 rounded-full bg-red-500/10 px-1.5 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-400">{{ t('dashboard.plan.priority') }}</span>
              </span>

              <span class="col-start-2 truncate text-xs @2xl:col-start-auto" :title="agentName(task.agentSlug)">
                <span class="badge max-w-full truncate">{{ agentName(task.agentSlug) }}</span>
              </span>
              <span class="col-start-2 @2xl:col-start-auto"><StatusBadge :status="task.status" /></span>
              <span class="col-start-2 text-xs whitespace-nowrap @2xl:col-start-auto" :class="dateOf(task).late ? 'font-medium text-red-500' : 'muted'">{{ dateOf(task).text }}</span>
            </div>
          </template>

          <NuxtLink v-if="data.plan.openCount > data.plan.open.length" to="/tasks" class="muted row-sep block px-4 py-2.5 text-xs hover:underline">
            {{ t('dashboard.plan.more', { n: data.plan.openCount - data.plan.open.length }) }}
          </NuxtLink>
        </section>

        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">{{ t('dashboard.alerts') }}</h2>
            <NuxtLink to="/advisor" class="muted text-xs hover:underline">{{ t('actions.seeAll') }} ({{ data.counts.insights }})</NuxtLink>
          </div>
          <p v-if="!data.insights.length" class="muted row-sep px-4 py-4 text-sm">{{ t('dashboard.noAlerts') }}</p>
          <NuxtLink v-for="insight in data.insights" :key="insight.id" to="/advisor" class="row-sep flex items-start gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="insight.priority === 1 ? 'bg-red-500' : insight.priority === 2 ? 'bg-amber-500' : 'bg-slate-400'" />
            <span class="min-w-0">
              <span class="block text-sm font-medium">{{ insight.title }}</span>
              <span class="muted block truncate text-xs">{{ t(`insightKinds.${insight.kind}`) }} · {{ insight.why }}</span>
            </span>
          </NuxtLink>
        </section>

        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">{{ t('dashboard.toApprove') }}</h2>
            <NuxtLink to="/approvals" class="muted text-xs hover:underline">{{ t('dashboard.openApprovals') }}</NuxtLink>
          </div>
          <p v-if="!data.approvals.length" class="muted row-sep px-4 py-4 text-sm">{{ t('dashboard.noApprovals') }}</p>
          <NuxtLink v-for="item in data.approvals" :key="item.id" to="/approvals" class="row-sep flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium">{{ item.title }}</span>
              <span class="muted block truncate text-xs">{{ item.summary }}</span>
            </span>
            <span class="muted shrink-0 text-xs">{{ timeAgo(item.createdAt) }}</span>
          </NuxtLink>
        </section>

        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">{{ t('dashboard.recentMissions') }}</h2>
            <NuxtLink to="/activity" class="muted text-xs hover:underline">{{ t('nav.activity') }}</NuxtLink>
          </div>
          <p v-if="!data.missions.length" class="muted row-sep px-4 py-4 text-sm">{{ t('dashboard.noMissions') }}</p>
          <NuxtLink v-for="mission in data.missions" :key="mission.id" to="/activity" class="row-sep flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span class="min-w-0 truncate text-sm">{{ mission.title }}</span>
            <span class="flex shrink-0 items-center gap-2">
              <span class="muted text-xs">{{ t('dashboard.steps', { done: mission.tasks.filter((task: any) => task.status === 'done').length, total: mission.tasks.length }) }}</span>
              <StatusBadge :status="mission.status" />
            </span>
          </NuxtLink>
        </section>
      </div>

      <div class="space-y-5">
        <section class="card">
          <h2 class="px-4 py-3 text-sm font-semibold">{{ t('dashboard.goals') }}</h2>
          <p v-if="!data.goals.length" class="muted row-sep px-4 py-4 text-sm">{{ t('dashboard.noGoals') }}</p>
          <div v-for="goal in data.goals" :key="goal.id" class="row-sep px-4 py-3">
            <p class="text-sm font-medium">{{ goal.name }}</p>
            <p class="muted text-xs">{{ [goal.data?.metric, goal.data?.target].filter(Boolean).join(' : ') }}<span v-if="goal.data?.deadline"> · {{ goal.data.deadline }}</span></p>
          </div>
        </section>

        <section class="card">
          <h2 class="px-4 py-3 text-sm font-semibold">{{ t('dashboard.feed') }}</h2>
          <p v-if="!data.events.length" class="muted row-sep px-4 py-4 text-sm">{{ t('dashboard.noFeed') }}</p>
          <div v-for="event in data.events" :key="event.id" class="row-sep px-4 py-2">
            <p class="text-xs"><span class="font-medium">{{ eventLabel(event.type) }}</span> <span class="muted">· {{ event.payload.title ?? event.payload.name ?? '' }}</span></p>
            <p class="muted text-[11px]">{{ timeAgo(event.createdAt) }}</p>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
