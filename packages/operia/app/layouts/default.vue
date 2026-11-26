<script setup lang="ts">
import { Activity, BookOpen, Bot, Brain, ChevronsUpDown, LayoutDashboard, Lightbulb, ListChecks, MessageSquare, Moon, Network, Plug, Plus, ScrollText, Settings, ShieldCheck, Sun, Target, Zap } from 'lucide-vue-next'

const { state, business, currentId, toasts, api, refresh, select } = useApp()
const { t } = useI18n()
const route = useRoute()

const counts = ref({ approvals: 0, insights: 0 })
const working = ref<Record<string, string>>({})
const switcher = ref(false)
const dark = ref(false)

const groups = [
  {
    label: 'nav.groups.pilot',
    items: [
      { to: '/', label: 'nav.dashboard', icon: LayoutDashboard },
      { to: '/chat', label: 'nav.chat', icon: MessageSquare },
      { to: '/approvals', label: 'nav.approvals', icon: ShieldCheck, badge: 'approvals' },
      { to: '/activity', label: 'nav.activity', icon: Activity },
      { to: '/tasks', label: 'nav.tasks', icon: ListChecks },
      { to: '/pipeline', label: 'nav.pipeline', icon: Target },
      { to: '/advisor', label: 'nav.advisor', icon: Lightbulb, badge: 'insights' },
    ],
  },
  {
    label: 'nav.groups.business',
    items: [
      { to: '/architecture', label: 'nav.architecture', icon: Network },
      { to: '/memory', label: 'nav.memory', icon: Brain },
      { to: '/agents', label: 'nav.agents', icon: Bot },
      { to: '/automation', label: 'nav.automation', icon: Zap },
      { to: '/connectors', label: 'nav.connectors', icon: Plug },
    ],
  },
  {
    label: 'nav.groups.tracking',
    items: [
      { to: '/journal', label: 'nav.journal', icon: ScrollText },
      { to: '/docs', label: 'nav.docs', icon: BookOpen },
      { to: '/settings', label: 'nav.settings', icon: Settings },
    ],
  },
] as const

const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to))
const workingList = computed(() => Object.values(working.value))

async function loadCounts() {
  if (!currentId.value) return
  try {
    const [approvals, insights] = await Promise.all([
      api('/approvals', { query: { status: 'pending' }, silent: true }),
      api('/insights', { query: { status: 'new' }, silent: true }),
    ])
    counts.value = { approvals: approvals.items.length, insights: insights.length }
  }
  catch { /* compteurs facultatifs */ }
}

function applyTheme(value: boolean) {
  dark.value = value
  document.documentElement.classList.toggle('dark', value)
  localStorage.setItem('operia.theme', value ? 'dark' : 'light')
}

function choose(id: string) {
  select(id)
  switcher.value = false
  working.value = {}
  navigateTo('/')
}

// Le sélecteur de business se referme au clic en dehors, à Échap et au changement de page.
const switcherEl = ref<HTMLElement | null>(null)
function closeOnOutside(event: MouseEvent) {
  if (switcher.value && switcherEl.value && !switcherEl.value.contains(event.target as Node)) switcher.value = false
}
function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') switcher.value = false
}
watch(() => route.fullPath, () => { switcher.value = false })

onMounted(() => {
  const stored = localStorage.getItem('operia.theme')
  applyTheme(stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches)
  loadCounts()
  document.addEventListener('mousedown', closeOnOutside)
  document.addEventListener('keydown', closeOnEscape)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', closeOnOutside)
  document.removeEventListener('keydown', closeOnEscape)
})
watch(currentId, loadCounts)
useLive(['approval.', 'insights.', 'insight.'], loadCounts)
useLive(['provider.', 'business.'], () => refresh())
useLiveRaw((event) => {
  if (event.businessId && event.businessId !== currentId.value) return
  if (event.type === 'run.started') working.value = { ...working.value, [event.payload.id]: event.payload.agentName }
  if (event.type === 'run.finished') {
    const { [event.payload.id]: _done, ...rest } = working.value
    working.value = rest
  }
})
</script>

<template>
  <div class="flex h-full">
    <aside class="flex w-60 shrink-0 flex-col border-e" style="background: var(--surface); border-color: var(--border)">
      <div class="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <div class="flex size-8 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">O</div>
        <div class="leading-tight">
          <p class="text-sm font-semibold">{{ state?.brand.name ?? 'Operia' }}</p>
          <p class="muted text-[11px]">{{ t('app.tagline') }}</p>
        </div>
      </div>

      <div ref="switcherEl" class="relative px-3 pb-2">
        <button class="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-sm" style="border-color: var(--border)" aria-haspopup="menu" :aria-expanded="switcher" @click="switcher = !switcher">
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ business?.name ?? t('nav.noBusiness') }}</span>
            <span class="muted block truncate text-[11px]">{{ business ? statusLabel(business.status) : t('nav.createBusiness') }}</span>
          </span>
          <ChevronsUpDown class="muted size-4 shrink-0" />
        </button>
        <div v-if="switcher" class="card absolute inset-x-3 top-full z-20 mt-1 py-1 shadow-xl">
          <button v-for="item in state?.businesses" :key="item.id" class="block w-full truncate px-3 py-1.5 text-start text-sm hover:bg-[var(--surface-2)]" :class="item.id === currentId ? 'font-semibold' : ''" @click="choose(item.id)">
            {{ item.name }}
          </button>
          <NuxtLink to="/onboarding?new=1" class="row-sep flex items-center gap-2 px-3 py-2 text-sm text-brand-600 dark:text-brand-300" @click="switcher = false">
            <Plus class="size-4" /> {{ t('nav.newBusiness') }}
          </NuxtLink>
        </div>
      </div>

      <nav class="flex-1 overflow-y-auto px-3 pb-3">
        <div v-for="group in groups" :key="group.label" class="mt-3">
          <p class="muted px-2 pb-1 text-[11px] font-semibold tracking-wide uppercase">{{ t(group.label) }}</p>
          <NuxtLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition"
            :class="isActive(item.to) ? 'bg-brand-500/10 font-medium text-brand-700 dark:text-brand-200' : 'hover:bg-[var(--surface-2)]'"
          >
            <component :is="item.icon" class="size-4 shrink-0" />
            <span class="flex-1 truncate">{{ t(item.label) }}</span>
            <span v-if="'badge' in item && counts[item.badge]" class="rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white">{{ counts[item.badge] }}</span>
          </NuxtLink>
        </div>
      </nav>

      <div class="space-y-2 border-t p-3" style="border-color: var(--border)">
        <div v-if="workingList.length" class="rounded-lg bg-blue-500/10 px-3 py-2 text-xs text-blue-600 dark:text-blue-300">
          <span class="me-1.5 inline-block size-1.5 animate-pulse rounded-full bg-current" />
          {{ t('nav.working', { agents: workingList.join(', ') }) }}
        </div>
        <NuxtLink v-if="state?.simulation" to="/settings" class="block rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <strong>{{ t('nav.simulation') }}</strong> — {{ t('nav.simulationHint') }}
        </NuxtLink>
        <div class="flex items-center justify-between">
          <NuxtLink v-if="state?.update?.latest" :to="{ path: '/settings', query: { tab: 'workspace' } }" class="flex items-center gap-1.5 text-[11px] font-medium text-brand-700 dark:text-brand-300" :title="t('nav.updateAvailable', { version: state.update.latest })">
            <span class="inline-block size-1.5 rounded-full bg-current" />v{{ state?.brand.version }} → {{ state.update.latest }}
          </NuxtLink>
          <span v-else class="muted text-[11px]">v{{ state?.brand.version }}</span>
          <button class="btn btn-ghost !p-1.5" :aria-label="dark ? t('nav.lightTheme') : t('nav.darkTheme')" @click="applyTheme(!dark)">
            <component :is="dark ? Sun : Moon" class="size-4" />
          </button>
        </div>
      </div>
    </aside>

    <main class="min-w-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-6xl px-6 py-6 lg:px-8">
        <!-- Operia vient d'être mis à jour : lien vers les nouveautés (jusqu'à ce qu'elles soient vues) -->
        <div v-if="state?.update?.updated" class="mb-5 flex flex-wrap items-center gap-2 rounded-lg bg-brand-500/10 px-4 py-2.5 text-sm" role="status">
          <span>{{ t('nav.updated', { from: state.update.updated.from, to: state.update.updated.to }) }}</span>
          <NuxtLink :to="{ path: '/settings', query: { tab: 'workspace' } }" class="font-medium underline">{{ t('nav.updatedNotes') }}</NuxtLink>
        </div>
        <slot />
      </div>
    </main>

    <div class="pointer-events-none fixed end-4 bottom-4 z-[60] flex w-80 flex-col gap-2">
      <div
        v-for="item in toasts"
        :key="item.id"
        class="card pointer-events-auto border-s-4 px-4 py-3 text-sm shadow-lg"
        :class="item.kind === 'error' ? 'border-s-red-500' : item.kind === 'success' ? 'border-s-emerald-500' : 'border-s-brand-500'"
      >
        {{ item.text }}
      </div>
    </div>
  </div>
</template>
