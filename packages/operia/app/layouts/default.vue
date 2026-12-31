<script setup lang="ts">
import { AlertCircle, CheckCircle2, ChevronsUpDown, CircleHelp, FlaskConical, Inbox, Info, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Sun, X } from 'lucide-vue-next'
// Importées ici : une constante utilisée seulement dans le gabarit n'est pas reconnue automatiquement.
import { BUSINESS_NAV, DOCS_NAV, PILOT_NAV, SETTINGS_NAV, type NavItem } from '~/composables/useNavigation'

const { state, business, currentId, toasts, requests, refresh, select } = useApp()
const { t } = useI18n()
const route = useRoute()
const { inbox } = useInbox()
const { panel, palette, openPanel, closePanel } = useOrchestratorPanel()

trackAssist()

// Parcours d'initialisation : la navigation s'efface, seule l'étape en cours compte.
const focused = computed(() => route.path === '/onboarding' || !state.value?.businesses.length)

const switcher = ref(false)
const drawer = ref(false)
const dark = ref(false)

// Barre réduite à ses icônes, au choix de l'utilisateur. Sur petit écran, le menu s'ouvre toujours en entier.
const wide = window.matchMedia('(min-width: 1024px)')
const isWide = ref(wide.matches)
const onWidth = (event: MediaQueryListEvent) => { isWide.value = event.matches }
const collapsed = ref(false)
try {
  collapsed.value = localStorage.getItem('operia.nav.collapsed') === '1'
}
catch { /* stockage indisponible */ }
const mini = computed(() => collapsed.value && isWide.value)
function toggleSidebar() {
  collapsed.value = !collapsed.value
  switcher.value = false
  try {
    localStorage.setItem('operia.nav.collapsed', collapsed.value ? '1' : '0')
  }
  catch { /* stockage indisponible */ }
}

const counts = useNavCounts()
/** Nom et compteur d'une rubrique, en infobulle quand la barre est réduite. */
function hint(id: string): string {
  const count = counts.value[id]
  return count?.n ? `${t(`nav.${id}`)} — ${t(`nav.counts.${id}`, { n: count.n }, count.n)}` : t(`nav.${id}`)
}
const isActive = (item: NavItem) => isInSection(item, route.path)

const SECTIONS = [
  { id: 'pilot', items: PILOT_NAV },
  { id: 'business', items: BUSINESS_NAV },
]

/** Sortie du parcours : vers un business déjà actif, ou retour au parcours depuis les réglages. */
const leaveTo = computed(() => {
  if (route.path !== '/onboarding') return !can('admin') ? null : { to: '/onboarding', label: 'actions.back', business: '' }
  // Le business en cours d'initialisation est enregistré : on peut revenir à un autre, puis le reprendre.
  const active = state.value?.businesses.filter(b => b.status === 'active') ?? []
  const target = active.find(b => b.id === currentId.value) ?? active[0]
  return target ? { to: '/', label: 'onboarding.leave', business: target.id } : null
})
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
  wide.addEventListener('change', onWidth)
  document.addEventListener('mousedown', closeOnOutside)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  wide.removeEventListener('change', onWidth)
  document.removeEventListener('mousedown', closeOnOutside)
  document.removeEventListener('keydown', onKey)
})
useLive(['provider.', 'business.', 'team.', 'license.'], () => refresh())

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
      class="lm-glass fixed inset-y-0 start-0 z-50 flex w-64 shrink-0 flex-col border-e transition-transform duration-300 lg:relative lg:z-40"
      :class="[drawer ? 'translate-x-0' : 'max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full', mini ? 'lg:w-16' : 'lg:w-60']"
      style="border-color: var(--border)"
      :aria-label="t('assist.navigation')"
    >
      <div class="flex items-center gap-2.5 pt-4 pb-3" :class="mini ? 'flex-col px-2' : 'ps-4 pe-2'">
        <div class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">O</div>
        <div v-if="!mini" class="min-w-0 flex-1 leading-tight">
          <p class="text-sm font-semibold">{{ state?.brand.name ?? 'Operia' }}</p>
          <p class="muted truncate text-[10px]">{{ t('app.tagline') }}</p>
        </div>
        <button class="btn btn-ghost btn-icon lg:hidden" :aria-label="t('actions.close')" @click="drawer = false"><X class="size-4" /></button>
        <button class="btn btn-ghost btn-icon hidden !size-8 lg:inline-flex" :title="mini ? t('nav.expand') : t('nav.collapse')" :aria-label="mini ? t('nav.expand') : t('nav.collapse')" :aria-expanded="!mini" @click="toggleSidebar">
          <component :is="mini ? PanelLeftOpen : PanelLeftClose" class="muted size-4 rtl:-scale-x-100" />
        </button>
      </div>

      <div ref="switcherEl" class="relative pb-2" :class="mini ? 'px-2' : 'px-3'">
        <button v-if="mini" class="mx-auto flex size-10 items-center justify-center rounded-lg border text-sm font-semibold transition hover:border-[var(--border-strong)]" style="border-color: var(--border); background: var(--surface)" :title="business?.name ?? t('nav.noBusiness')" :aria-label="business?.name ?? t('nav.noBusiness')" aria-haspopup="menu" :aria-expanded="switcher" @click="switcher = !switcher">
          {{ [...(business?.name ?? '?')][0]?.toUpperCase() }}
        </button>
        <button v-else class="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-sm transition hover:border-[var(--border-strong)]" style="border-color: var(--border); background: var(--surface)" aria-haspopup="menu" :aria-expanded="switcher" @click="switcher = !switcher">
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ business?.name ?? t('nav.noBusiness') }}</span>
            <span class="muted block truncate text-[11px]">{{ business ? statusLabel(business.status) : t('nav.createBusiness') }}</span>
          </span>
          <ChevronsUpDown class="muted size-4 shrink-0" />
        </button>
        <div v-if="switcher" class="card lm-pop absolute z-20 py-1 shadow-xl" :class="mini ? 'start-full top-0 ms-1 w-56' : 'inset-x-3 top-full mt-1'" role="menu">
          <button v-for="item in state?.businesses" :key="item.id" role="menuitem" class="block w-full truncate px-3 py-1.5 text-start text-sm hover:bg-[var(--surface-2)]" :class="item.id === currentId ? 'font-semibold' : ''" @click="choose(item.id)">
            {{ item.name }}
          </button>
          <NuxtLink v-if="can('admin')" to="/onboarding?new=1" role="menuitem" class="row-sep flex items-center gap-2 px-3 py-2 text-sm text-brand-600 dark:text-brand-300" @click="switcher = false">
            <Plus class="size-4" /> {{ t('nav.newBusiness') }}
          </NuxtLink>
        </div>
      </div>

      <nav class="flex-1 overflow-y-auto pb-3" :class="mini ? 'px-2' : 'px-3'">
        <div v-for="section in SECTIONS" :key="section.id" class="mt-3 first:mt-1" :class="mini ? 'border-t pt-3 first:border-t-0 first:pt-0' : ''" style="border-color: var(--border)">
          <p :id="`nav-${section.id}`" :class="mini ? 'sr-only' : 'eyebrow px-2 py-1.5'">{{ t(`nav.groups.${section.id}`) }}</p>
          <div role="group" :aria-labelledby="`nav-${section.id}`">
            <NuxtLink
              v-for="item in allowed(section.items)"
              :key="item.id"
              :to="item.to"
              class="relative flex items-center rounded-lg text-sm transition pointer-coarse:py-2.5"
              :class="[isActive(item) ? 'bg-brand-500/10 font-medium text-brand-700 dark:text-brand-200' : 'hover:bg-[var(--surface-2)]', mini ? 'justify-center py-2.5' : 'gap-2.5 px-2 py-1.5']"
              :title="mini ? hint(item.id) : undefined"
              :aria-current="isActive(item) ? 'page' : undefined"
            >
              <span v-if="isActive(item)" class="absolute inset-y-1.5 start-0 w-0.5 rounded-full" style="background: rgb(var(--accent-rgb)); box-shadow: 0 0 8px rgb(var(--accent-rgb) / 0.7)" />
              <component :is="item.icon" class="size-4 shrink-0" />
              <span :class="mini ? 'sr-only' : 'flex-1 truncate'">{{ t(`nav.${item.id}`) }}</span>
              <!-- Plein : attend une décision (compté dans « À faire »). Gris : à regarder quand on veut. -->
              <span
                v-if="counts[item.id]?.n"
                class="rounded-full font-mono font-semibold"
                :class="[counts[item.id]!.kind === 'waiting' ? 'bg-brand-600 text-white' : 'muted bg-[var(--surface-2)]', mini ? 'absolute end-0 top-0 px-0.5 text-[10px] leading-3.5' : 'px-1.5 text-[11px]']"
                :title="t(`nav.counts.${item.id}`, { n: counts[item.id]!.n }, counts[item.id]!.n)"
              >{{ counts[item.id]!.n }}</span>
            </NuxtLink>
          </div>
        </div>
      </nav>

      <div class="space-y-2 border-t" :class="mini ? 'p-2' : 'p-3'" style="border-color: var(--border)">
        <p v-if="state?.simulation && !can('admin')" class="rounded-lg bg-amber-500/15 py-2 text-center text-xs font-semibold text-amber-700 dark:text-amber-300" :title="t('nav.simulation')"><FlaskConical class="mx-auto size-4" /><span :class="mini ? 'sr-only' : ''">{{ t('nav.simulation') }}</span></p>
        <NuxtLink v-else-if="state?.simulation && mini" to="/settings?tab=models" class="flex justify-center rounded-lg bg-amber-500/15 py-2.5 text-amber-700 dark:text-amber-300" :title="`${t('nav.simulation')} — ${t('nav.simulationHint')}`" :aria-label="`${t('nav.simulation')} — ${t('nav.simulationHint')}`">
          <FlaskConical class="size-4" />
        </NuxtLink>
        <NuxtLink v-else-if="state?.simulation" to="/settings?tab=models" class="block rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <strong>{{ t('nav.simulation') }}</strong> — {{ t('nav.simulationHint') }}
        </NuxtLink>
        <div class="flex items-center justify-between gap-2" :class="mini ? 'flex-col-reverse' : ''">
          <NuxtLink v-if="state?.update?.latest" :to="{ path: '/settings', query: { tab: 'workspace' } }" class="flex items-center gap-1.5 text-[11px] font-medium text-brand-700 dark:text-brand-300" :title="t('nav.updateAvailable', { version: state.update.latest })">
            <span class="inline-block size-1.5 rounded-full bg-current" /><template v-if="mini">{{ state.update.latest }}</template><template v-else>v{{ state?.brand.version }} → {{ state.update.latest }}</template>
          </NuxtLink>
          <span v-else class="muted font-mono text-[11px]">v{{ state?.brand.version }}</span>
          <NuxtLink
            :to="SETTINGS_NAV.to"
            class="flex items-center rounded-lg text-sm transition pointer-coarse:py-2.5"
            :class="[isActive(SETTINGS_NAV) ? 'bg-brand-500/10 font-medium text-brand-700 dark:text-brand-200' : 'hover:bg-[var(--surface-2)]', mini ? 'w-full justify-center py-2.5' : 'gap-2 px-2 py-1.5']"
            :title="mini ? t('nav.settings') : undefined"
            :aria-current="isActive(SETTINGS_NAV) ? 'page' : undefined"
          >
            <span :class="mini ? 'sr-only' : ''">{{ t('nav.settings') }}</span> <component :is="SETTINGS_NAV.icon" class="size-4 shrink-0" />
          </NuxtLink>
        </div>
      </div>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Barre du haut : recherche, documentation, activité, ce qui attend, aide -->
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
        <NuxtLink v-if="!focused" :to="DOCS_NAV.to" class="btn btn-ghost btn-icon shrink-0" :class="isActive(DOCS_NAV) ? 'bg-brand-500/10 text-brand-700 dark:text-brand-200' : ''" :title="t('nav.docs')" :aria-label="t('nav.docs')" :aria-current="isActive(DOCS_NAV) ? 'page' : undefined">
          <component :is="DOCS_NAV.icon" class="size-4" />
        </NuxtLink>

        <div class="ms-auto flex items-center gap-1.5 sm:gap-2">
          <NuxtLink v-if="focused && leaveTo" :to="leaveTo.to" class="btn h-9" @click="leaveTo.business && select(leaveTo.business)"><X class="size-4" /> {{ t(leaveTo.label) }}</NuxtLink>
          <ActivityIndicator v-if="!focused" />

          <button v-if="!focused" class="btn relative h-9 !px-2.5" :title="t('assist.waitingTitle')" :aria-label="t('assist.waiting', { n: waiting }, waiting)" @click="togglePanel('inbox')">
            <Inbox class="size-4" />
            <span class="hidden md:inline">{{ t('assist.waitingShort') }}</span>
            <span v-if="waiting" class="absolute -end-1.5 -top-1.5 min-w-5 rounded-full bg-brand-600 px-1 text-center font-mono text-[11px] leading-5 font-semibold text-white md:static md:ms-0.5 md:leading-4">{{ waiting }}</span>
          </button>

          <button v-if="!focused" class="btn h-9 !px-2.5" :title="t('assist.helpTitle')" :aria-label="t('assist.helpTitle')" @click="togglePanel('guide')">
            <CircleHelp class="size-4" />
            <span class="hidden md:inline">{{ t('assist.help') }}</span>
          </button>

          <button class="btn btn-ghost btn-icon" :aria-label="dark ? t('nav.lightTheme') : t('nav.darkTheme')" :title="dark ? t('nav.lightTheme') : t('nav.darkTheme')" @click="applyTheme(!dark)">
            <component :is="dark ? Sun : Moon" class="size-4" />
          </button>
          <AccountMenu />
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
          <LicenseBanner />
          <slot />
        </div>
      </main>
    </div>

    <OrchestratorPanel />
    <ConfirmDialog />
    <CommandPalette @toggle-theme="applyTheme(!dark)" />

    <div class="pointer-events-none fixed bottom-4 left-1/2 z-[90] flex w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 flex-col items-stretch gap-2" aria-live="polite">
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
