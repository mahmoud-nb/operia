<script setup lang="ts">
import { Activity, AlertCircle, BookOpen, Bot, Brain, CheckCircle2, ChevronsUpDown, Inbox, Info, LayoutDashboard, Lightbulb, ListChecks, Menu, MessageSquare, Moon, Network, Plug, Plus, ScrollText, Search, Settings, ShieldCheck, Sparkles, Sun, Target, X, Zap } from 'lucide-vue-next'

const { state, business, currentId, toasts, requests, api, refresh, select } = useApp()
const { t } = useI18n()
const route = useRoute()
const { inbox } = useInbox()
const { panel, palette, openPanel, closePanel } = useOrchestratorPanel()

trackAssist()

// Parcours d'initialisation : la navigation s'efface, seule l'étape en cours compte.
const focused = computed(() => route.path === '/onboarding' || !state.value?.businesses.length)

const insights = ref(0)
const switcher = ref(false)
const drawer = ref(false)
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
const pages = groups.flatMap(group => group.items.map(item => ({ to: item.to, label: item.label, icon: item.icon })))

const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to))
/** Sortie du parcours : vers un business déjà actif, ou retour au parcours depuis les réglages. */
const leaveTo = computed(() => {
  if (route.path !== '/onboarding') return { to: '/onboarding', label: 'actions.back', business: '' }
  // Le business en cours d'initialisation est enregistré : on peut revenir à un autre, puis le reprendre.
  const active = state.value?.businesses.filter(b => b.status === 'active') ?? []
  const target = active.find(b => b.id === currentId.value) ?? active[0]
  return target ? { to: '/', label: 'onboarding.leave', business: target.id } : null
})
const counts = computed<Record<string, number>>(() => ({
  approvals: inbox.value?.items.filter(item => item.kind === 'approval').length ?? 0,
  insights: insights.value,
}))
const waiting = computed(() => inbox.value?.total ?? 0)
const isMac = import.meta.client && /Mac|iPhone|iPad/.test(navigator.platform)
const mod = isMac ? '⌘' : 'Ctrl'

// La barre de chargement n'apparaît que si une requête dure : pas de clignotement.
const loading = ref(false)
let loadingTimer: ReturnType<typeof setTimeout> | null = null
watch(requests, (value) => {
  if (loadingTimer) clearTimeout(loadingTimer)
  if (value > 0) loadingTimer = setTimeout(() => { loading.value = true }, 200)
  else loading.value = false
})

async function loadInsights() {
  if (!currentId.value) return
  try {
    // Seuls les conseils urgents sont signalés, et pas avant l'activation du business.
    const list = business.value?.status === 'active' ? await api<any[]>('/insights', { query: { status: 'new' }, silent: true }) : []
    insights.value = list.filter(insight => insight.priority === 1).length
  }
  catch { /* compteur facultatif */ }
}

function applyTheme(value: boolean) {
  dark.value = value
  document.documentElement.classList.toggle('dark', value)
  try {
    localStorage.setItem('operia.theme', value ? 'dark' : 'light')
  }
  catch { /* stockage indisponible */ }
}

function choose(id: string) {
  select(id)
  switcher.value = false
  navigateTo('/')
}

function togglePanel(tab: 'inbox' | 'guide' | 'chat') {
  if (panel.value.open && panel.value.tab === tab) closePanel()
  else openPanel(tab)
}

// Le sélecteur de business se referme au clic en dehors, à Échap et au changement de page.
const switcherEl = ref<HTMLElement | null>(null)
function closeOnOutside(event: MouseEvent) {
  if (switcher.value && switcherEl.value && !switcherEl.value.contains(event.target as Node)) switcher.value = false
}
function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    switcher.value = false
    drawer.value = false
  }
  // Raccourcis : Ctrl/⌘ + K (palette), Ctrl/⌘ + J (orchestrateur).
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    const key = event.key.toLowerCase()
    if (key === 'k') {
      event.preventDefault()
      palette.value = !palette.value
    }
    else if (key === 'j') {
      event.preventDefault()
      if (panel.value.open) closePanel()
      else openPanel(waiting.value ? 'inbox' : 'guide')
    }
  }
}
watch(() => route.fullPath, () => {
  switcher.value = false
  drawer.value = false
})
// Une nouvelle page s'ouvre en haut ; un simple changement de filtre ou d'onglet garde la position.
watch(() => route.path, () => document.getElementById('main')?.scrollTo({ top: 0 }))

onMounted(() => {
  let stored: string | null = null
  try {
    stored = localStorage.getItem('operia.theme')
  }
  catch { /* stockage indisponible */ }
  applyTheme(stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches)
  loadInsights()
  document.addEventListener('mousedown', closeOnOutside)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', closeOnOutside)
  document.removeEventListener('keydown', onKey)
})
watch(() => [currentId.value, business.value?.status], loadInsights)
useLive(['insights.', 'insight.'], loadInsights)
useLive(['provider.', 'business.'], () => refresh())

const TOAST_ICONS = { success: CheckCircle2, error: AlertCircle, info: Info }
</script>

<template>
  <div class="flex h-full">
    <a href="#main" class="sr-only z-[90] rounded-lg bg-brand-600 px-3 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:start-3 focus:top-3">{{ t('assist.skip') }}</a>

    <!-- Requêtes en cours -->
    <div v-if="loading" class="lm-loader fixed inset-x-0 top-0 z-[70]" role="progressbar" :aria-label="t('assist.loading')" />

    <!-- Voile du menu sur mobile -->
    <div v-if="drawer" class="lm-fade fixed inset-0 z-40 bg-black/40 lg:hidden" @click="drawer = false" />

    <aside
      v-if="!focused"
      class="lm-glass fixed inset-y-0 start-0 z-50 flex w-64 shrink-0 flex-col border-e transition-transform duration-300 lg:static lg:z-auto lg:w-60"
      :class="drawer ? 'translate-x-0' : 'max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full'"
      style="border-color: var(--border)"
      :aria-label="t('assist.navigation')"
    >
      <div class="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <div class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">O</div>
        <div class="min-w-0 flex-1 leading-tight">
          <p class="text-sm font-semibold">{{ state?.brand.name ?? 'Operia' }}</p>
          <p class="muted truncate text-[11px]">{{ t('app.tagline') }}</p>
        </div>
        <button class="btn btn-ghost btn-icon lg:hidden" :aria-label="t('actions.close')" @click="drawer = false"><X class="size-4" /></button>
      </div>

      <div ref="switcherEl" class="relative px-3 pb-2">
        <button class="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-sm transition hover:border-[var(--border-strong)]" style="border-color: var(--border); background: var(--surface)" aria-haspopup="menu" :aria-expanded="switcher" @click="switcher = !switcher">
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ business?.name ?? t('nav.noBusiness') }}</span>
            <span class="muted block truncate text-[11px]">{{ business ? statusLabel(business.status) : t('nav.createBusiness') }}</span>
          </span>
          <ChevronsUpDown class="muted size-4 shrink-0" />
        </button>
        <div v-if="switcher" class="card lm-pop absolute inset-x-3 top-full z-20 mt-1 py-1 shadow-xl" role="menu">
          <button v-for="item in state?.businesses" :key="item.id" role="menuitem" class="block w-full truncate px-3 py-1.5 text-start text-sm hover:bg-[var(--surface-2)]" :class="item.id === currentId ? 'font-semibold' : ''" @click="choose(item.id)">
            {{ item.name }}
          </button>
          <NuxtLink to="/onboarding?new=1" role="menuitem" class="row-sep flex items-center gap-2 px-3 py-2 text-sm text-brand-600 dark:text-brand-300" @click="switcher = false">
            <Plus class="size-4" /> {{ t('nav.newBusiness') }}
          </NuxtLink>
        </div>
      </div>

      <nav class="flex-1 overflow-y-auto px-3 pb-3">
        <div v-for="group in groups" :key="group.label" class="mt-3">
          <p class="eyebrow px-2 pb-1">{{ t(group.label) }}</p>
          <NuxtLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="relative flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition pointer-coarse:py-2.5"
            :class="isActive(item.to) ? 'bg-brand-500/10 font-medium text-brand-700 dark:text-brand-200' : 'hover:bg-[var(--surface-2)]'"
            :aria-current="isActive(item.to) ? 'page' : undefined"
          >
            <span v-if="isActive(item.to)" class="absolute inset-y-1.5 start-0 w-0.5 rounded-full" style="background: rgb(var(--accent-rgb)); box-shadow: 0 0 8px rgb(var(--accent-rgb) / 0.7)" />
            <component :is="item.icon" class="size-4 shrink-0" />
            <span class="flex-1 truncate">{{ t(item.label) }}</span>
            <span v-if="'badge' in item && counts[item.badge]" class="rounded-full bg-brand-600 px-1.5 font-mono text-[11px] font-semibold text-white">{{ counts[item.badge] }}</span>
          </NuxtLink>
        </div>
      </nav>

      <div class="space-y-2 border-t p-3" style="border-color: var(--border)">
        <NuxtLink v-if="state?.simulation" to="/settings?tab=models" class="block rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <strong>{{ t('nav.simulation') }}</strong> — {{ t('nav.simulationHint') }}
        </NuxtLink>
        <div class="flex items-center justify-between">
          <NuxtLink v-if="state?.update?.latest" :to="{ path: '/settings', query: { tab: 'workspace' } }" class="flex items-center gap-1.5 text-[11px] font-medium text-brand-700 dark:text-brand-300" :title="t('nav.updateAvailable', { version: state.update.latest })">
            <span class="inline-block size-1.5 rounded-full bg-current" />v{{ state?.brand.version }} → {{ state.update.latest }}
          </NuxtLink>
          <span v-else class="muted font-mono text-[11px]">v{{ state?.brand.version }}</span>
        </div>
      </div>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Barre du haut : recherche, activité, ce qui attend, orchestrateur -->
      <header class="lm-glass sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:px-5" style="border-color: var(--border)">
        <button v-if="!focused" class="btn btn-ghost btn-icon lg:hidden" :aria-label="t('assist.menu')" :aria-expanded="drawer" @click="drawer = true"><Menu class="size-5" /></button>

        <template v-if="focused">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">O</span>
          <span class="text-sm font-semibold">{{ state?.brand.name ?? 'Operia' }}</span>
        </template>
        <button v-else class="btn h-9 min-w-0 flex-1 justify-start gap-2 font-normal sm:max-w-sm" :aria-label="t('assist.palette.title')" @click="palette = true">
          <Search class="muted size-4 shrink-0" />
          <span class="muted hidden truncate sm:inline">{{ t('assist.searchPlaceholder') }}</span>
          <span class="ms-auto hidden items-center gap-1 sm:flex"><span class="kbd">{{ mod }}</span><span class="kbd">K</span></span>
        </button>

        <div class="ms-auto flex items-center gap-1.5 sm:gap-2">
          <NuxtLink v-if="focused && leaveTo" :to="leaveTo.to" class="btn h-9" @click="leaveTo.business && select(leaveTo.business)"><X class="size-4" /> {{ t(leaveTo.label) }}</NuxtLink>
          <ActivityIndicator v-if="!focused" />

          <button v-if="!focused" class="btn relative h-9 !px-2.5" :title="t('assist.waitingTitle')" :aria-label="t('assist.waiting', { n: waiting }, waiting)" @click="togglePanel('inbox')">
            <Inbox class="size-4" />
            <span class="hidden md:inline">{{ t('assist.waitingShort') }}</span>
            <span v-if="waiting" class="absolute -end-1.5 -top-1.5 min-w-5 rounded-full bg-brand-600 px-1 text-center font-mono text-[11px] leading-5 font-semibold text-white md:static md:ms-0.5 md:leading-4">{{ waiting }}</span>
          </button>

          <button v-if="!focused" class="btn h-9" :title="t('assist.orchestratorTitle', { mod })" @click="togglePanel(waiting ? 'inbox' : 'guide')">
            <Sparkles class="size-4 text-brand-500" />
            <span class="hidden sm:inline">{{ t('assist.orchestrator') }}</span>
          </button>

          <button class="btn btn-ghost btn-icon" :aria-label="dark ? t('nav.lightTheme') : t('nav.darkTheme')" :title="dark ? t('nav.lightTheme') : t('nav.darkTheme')" @click="applyTheme(!dark)">
            <component :is="dark ? Sun : Moon" class="size-4" />
          </button>
        </div>
      </header>

      <main id="main" class="relative min-w-0 flex-1 overflow-y-auto" tabindex="-1">
        <!-- Pas de « key » ici : elle monterait chaque page deux fois. L'entrée est animée par la page elle-même. -->
        <div class="page-enter mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
          <!-- Operia vient d'être mis à jour : lien vers les nouveautés (jusqu'à ce qu'elles soient vues) -->
          <div v-if="state?.update?.updated" class="mb-5 flex flex-wrap items-center gap-2 rounded-lg bg-brand-500/10 px-4 py-2.5 text-sm" role="status">
            <span>{{ t('nav.updated', { from: state.update.updated.from, to: state.update.updated.to }) }}</span>
            <NuxtLink :to="{ path: '/settings', query: { tab: 'workspace' } }" class="font-medium underline">{{ t('nav.updatedNotes') }}</NuxtLink>
          </div>
          <slot />
        </div>
      </main>
    </div>

    <OrchestratorPanel />
    <ConfirmDialog />
    <CommandPalette :pages="pages" @toggle-theme="applyTheme(!dark)" />

    <div class="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 flex-col items-stretch gap-2" aria-live="polite">
      <div
        v-for="item in toasts"
        :key="item.id"
        class="lm-pop pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm"
        style="background: var(--overlay); border-color: var(--border); box-shadow: var(--shadow-pop)"
        :role="item.kind === 'error' ? 'alert' : 'status'"
      >
        <component :is="TOAST_ICONS[item.kind]" class="mt-0.5 size-4 shrink-0" :class="item.kind === 'error' ? 'text-red-500' : item.kind === 'success' ? 'text-emerald-500' : 'text-brand-500'" />
        <span dir="auto">{{ item.text }}</span>
      </div>
    </div>
  </div>
</template>
