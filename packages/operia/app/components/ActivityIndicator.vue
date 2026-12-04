<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'

// Ce qui travaille en ce moment : agents en exécution, missions en cours.
// Toujours visible dans la barre du haut ; le détail s'ouvre au clic.
const { t } = useI18n()
const { runs, missions, busy, count } = useActivity()
const route = useRoute()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | null = null

/** Exécutions hors missions (les étapes de mission s'affichent sous leur mission). */
const loose = computed(() => runs.value.filter(run => !run.missionId))
const runOf = (missionId: string) => runs.value.find(run => run.missionId === missionId)

function elapsed(from: string): string {
  const seconds = Math.max(0, Math.round((now.value - new Date(from).getTime()) / 1000))
  return seconds < 60 ? t('assist.activity.seconds', { n: seconds }) : t('assist.activity.minutes', { n: Math.floor(seconds / 60) })
}

const label = (run: { purpose: string, title: string }) => run.title || purposeLabel(run.purpose)

function onDocument(event: MouseEvent) {
  if (open.value && root.value && !root.value.contains(event.target as Node)) open.value = false
}
function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}
watch(open, (value) => {
  if (tick) clearInterval(tick)
  tick = value ? setInterval(() => { now.value = Date.now() }, 1000) : null
  now.value = Date.now()
})
onMounted(() => {
  document.addEventListener('mousedown', onDocument)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocument)
  document.removeEventListener('keydown', onKey)
  if (tick) clearInterval(tick)
})
watch(() => route.fullPath, () => { open.value = false })
</script>

<template>
  <div ref="root" class="relative">
    <button
      class="btn h-9 gap-2 !rounded-full !px-3"
      :class="busy ? '!border-brand-500/40 !bg-brand-500/10' : ''"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :title="busy ? t('assist.activity.busyTitle') : t('assist.activity.idleTitle')"
      @click="open = !open"
    >
      <span class="lm-pulse" :class="busy ? '' : 'is-idle'" />
      <span role="status" class="text-xs font-medium">
        <template v-if="busy">{{ t('assist.activity.busy', { n: count }, count) }}</template>
        <span v-else class="hidden sm:inline">{{ t('assist.activity.idle') }}</span>
      </span>
    </button>

    <div v-if="open" class="card lm-pop absolute end-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] p-0 shadow-xl" role="dialog" :aria-label="t('assist.activity.title')">
      <div class="flex items-center justify-between border-b px-4 py-2.5" style="border-color: var(--border)">
        <p class="text-sm font-semibold">{{ t('assist.activity.title') }}</p>
        <span class="muted text-xs">{{ busy ? t('assist.activity.live') : t('assist.activity.idle') }}</span>
      </div>

      <div class="max-h-[60vh] overflow-y-auto p-2">
        <p v-if="!busy" class="muted px-2 py-4 text-center text-sm">{{ t('assist.activity.nothing') }}</p>

        <NuxtLink
          v-for="mission in missions"
          :key="mission.id"
          :to="mission.conversationId ? `/chat?c=${mission.conversationId}` : '/activity'"
          class="block rounded-lg px-2.5 py-2 hover:bg-[var(--surface-2)]"
        >
          <div class="flex items-center gap-2">
            <span class="lm-pulse is-sm" />
            <span class="min-w-0 flex-1 truncate text-sm font-medium">{{ mission.title }}</span>
            <span class="muted font-mono text-[11px]">{{ mission.done }}/{{ mission.total }}</span>
          </div>
          <div class="mt-1.5 h-1 overflow-hidden rounded-full" style="background: var(--surface-2)">
            <div class="h-full rounded-full bg-brand-500 transition-[width] duration-500" :style="{ width: `${mission.total ? Math.round((mission.done / mission.total) * 100) : 0}%` }" />
          </div>
          <p class="muted mt-1 truncate text-xs">
            <template v-if="mission.current">{{ t('assist.activity.step', { agent: mission.current.agentName, step: mission.current.title }) }}</template>
            <template v-else>{{ t('assist.activity.starting') }}</template>
            <template v-if="runOf(mission.id)?.tool"> · {{ runOf(mission.id)?.tool }}</template>
          </p>
        </NuxtLink>

        <div v-for="run in loose" :key="run.id" class="rounded-lg px-2.5 py-2">
          <div class="flex items-center gap-2">
            <span class="lm-pulse is-sm" />
            <span class="min-w-0 flex-1 truncate text-sm font-medium">{{ run.agentName }}</span>
            <span class="muted font-mono text-[11px]">{{ elapsed(run.startedAt) }}</span>
          </div>
          <p class="muted mt-0.5 truncate text-xs">{{ label(run) }}<template v-if="run.tool"> · {{ run.tool }}</template></p>
        </div>
      </div>

      <NuxtLink to="/activity" class="flex items-center justify-between border-t px-4 py-2.5 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" style="border-color: var(--border)">
        {{ t('assist.activity.open') }} <ArrowRight class="size-3.5 rtl:rotate-180" />
      </NuxtLink>
    </div>
  </div>
</template>
