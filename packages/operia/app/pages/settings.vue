<script setup lang="ts">
import { Check, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'
import { LOCALES, type LocaleCode } from '~/i18n'

// Réglages : langue de l'interface, fournisseurs LLM et clés API, routage des
// modèles par niveau, identité du business, espace de travail.
const { api, currentId, business, refresh, toast, state, setLocale } = useApp()
const { t, locale } = useI18n()
const { me } = usePerson()
const route = useRoute()

const tabs = computed(() => [
  { id: 'preferences', role: 'viewer' as Role },
  // Un compte n'existe qu'en équipe.
  ...(me.value.id ? [{ id: 'account', role: 'viewer' as Role }] : []),
  { id: 'models', role: 'admin' as Role },
  { id: 'compare', role: 'admin' as Role },
  { id: 'business', role: 'manager' as Role },
  { id: 'team', role: 'admin' as Role },
  { id: 'license', role: 'admin' as Role },
  { id: 'workspace', role: 'admin' as Role },
].filter(item => can(item.role)).map(({ id }) => ({ id, label: t(`settings.tabs.${id}`) })))

const wanted = ref(String(route.query.tab ?? 'preferences'))
/** Onglet affiché : celui demandé, s'il est accessible à cette personne. */
const tab = computed({
  get: () => (tabs.value.some(item => item.id === wanted.value) ? wanted.value : 'preferences'),
  set: (value) => { wanted.value = value },
})
// Lien vers un onglet depuis une autre partie de l'interface (ex. la version dans la barre latérale).
watch(() => route.query.tab, (value) => {
  if (value) tab.value = String(value)
})
// Données inventées par la simulation : visibles et supprimables ici.
const { world, load: loadWorld, clear: clearWorld } = useWorld()
onMounted(loadWorld)
const data = ref<any>({ providers: [], routing: {}, tierOrder: [] })
const selected = ref<any>(null)
const form = ref<any>({})
const identity = ref<any>(null)
const settings = ref<any>(null)
const busy = ref(false)
const confirmDelete = ref('')
// Recherche sémantique : modèle d'embedding et état de l'index du business courant.
const embeddings = ref<any>(null)
const index = ref<any>(null)
const otherEmbedding = ref('')
const editingOther = ref(false)
let indexPoll: ReturnType<typeof setTimeout> | undefined
// Comparatif des modèles.
const comparison = ref<any>(null)
const TIER_ORDER = ['reasoning', 'balanced', 'fast']

const ready = (p: any) => p.enabled && (p.hasKey || p.keyless)
// Choix des modèles (stratégie, repli, escalade) : composant dédié, rechargé quand un fournisseur change.
const routingPanel = ref<{ load: () => Promise<void> } | null>(null)

function openProviderById(id: string) {
  const provider = data.value.providers.find((p: any) => p.id === id)
  if (provider) open(provider)
}
const FIELDS = ['name', 'brand', 'tagline', 'website', 'country'] as const
const LONG = ['activity', 'mission', 'vision', 'values'] as const
const BUSINESS_LANGUAGES = ['en', 'fr', 'ar', 'es', 'de']
const indexing = computed(() => Boolean(index.value?.running || ((index.value?.pending || index.value?.previous) && !index.value?.lastError)))
const providerName = (id: string) => data.value.providers.find((p: any) => p.id === id)?.name ?? id
const kindCounts = computed(() => Object.entries(index.value?.byKind ?? {}).map(([kind, count]) => `${t(`searchKinds.${kind}`)} ${count}`).join(' · '))

async function load() {
  data.value = await api('/providers')
  settings.value = await api('/settings')
  if (currentId.value) identity.value = await api('/business')
  if (!can('admin')) return
  if (selected.value) open(data.value.providers.find((p: any) => p.id === selected.value.id))
  await Promise.all([loadEmbeddings(), routingPanel.value?.load()])
}

/** Valeur du sélecteur : 'auto', 'local', un modèle du catalogue, ou '__other' pour une référence libre. */
const embeddingValue = computed(() => {
  const setting = embeddings.value?.setting ?? 'auto'
  if (editingOther.value) return '__other'
  if (setting === 'auto' || setting === 'local' || embeddings.value?.options.some((o: any) => o.ref === setting)) return setting
  return '__other'
})

async function loadEmbeddings() {
  embeddings.value = await api('/embeddings')
  const setting = embeddings.value.setting
  if (setting !== 'auto' && setting !== 'local' && !embeddings.value.options.some((o: any) => o.ref === setting)) otherEmbedding.value = setting
  await loadIndex()
}

async function loadIndex() {
  clearTimeout(indexPoll)
  index.value = currentId.value ? await api('/memory/index') : null
  // Indexation en cours : on suit l'avancement (sauf échec, signalé par la dernière erreur).
  if (indexing.value) indexPoll = setTimeout(loadIndex, 2500)
}

async function setEmbedding(value: string) {
  if (value === '__other') {
    editingOther.value = true
    return
  }
  editingOther.value = false
  embeddings.value = await api('/embeddings', { method: 'PUT', body: { model: value } })
  toast(t('settings.search.saved'), 'success')
  setTimeout(loadIndex, 800)
}

async function saveOtherEmbedding() {
  if (!otherEmbedding.value.trim()) return
  await setEmbedding(otherEmbedding.value.trim())
}

async function rebuild() {
  index.value = await api('/memory/index/rebuild', { method: 'POST' })
  toast(t('settings.search.rebuilt'), 'success')
  setTimeout(loadIndex, 800)
}
onBeforeUnmount(() => clearTimeout(indexPoll))

async function changeLocale(code: LocaleCode) {
  if (code === locale.value) return
  await setLocale(code)
  toast(t('settings.language.changed'), 'success')
  // Les textes produits par le serveur (fournisseurs, conseils…) suivent la nouvelle langue.
  await load()
}

function open(provider: any) {
  selected.value = provider
  form.value = { apiKey: '', baseUrl: provider.baseUrl, models: JSON.parse(JSON.stringify(provider.models)) }
}

async function save(patch: Record<string, any> = {}) {
  busy.value = true
  try {
    const body: any = { baseUrl: form.value.baseUrl, models: form.value.models, ...patch }
    if (form.value.apiKey.trim()) {
      body.apiKey = form.value.apiKey.trim()
      body.enabled = true
    }
    await api(`/providers/${selected.value.id}`, { method: 'PATCH', body })
    await Promise.all([load(), refresh()])
    if (tab.value === 'compare') await loadComparison()
    toast(t('settings.providerSaved'), 'success')
  }
  finally {
    busy.value = false
  }
}

async function test() {
  await save(selected.value.keyless ? { enabled: true } : {})
  busy.value = true
  try {
    const result = await api(`/providers/${selected.value.id}/test`, { method: 'POST' })
    toast(testMessage(result), result.ok ? 'success' : 'error')
    await Promise.all([load(), refresh()])
  }
  finally {
    busy.value = false
  }
}

/** Résultat du test : connexion, modèles découverts, tarifs mis à jour. */
function testMessage(result: any): string {
  if (!result.ok) return result.message
  const parts = [result.models !== undefined ? t('settings.testOk', { n: result.models }) : result.message]
  const prices = result.prices
  if (prices) {
    parts.push(t('settings.prices.summary', { updated: prices.updated, filled: prices.filled, missing: prices.missing.length }))
    if (prices.hints) parts.push(t('settings.prices.hints', { n: prices.hints }))
    if (prices.marketError) parts.push(prices.marketError)
  }
  return parts.join(' ')
}

// ───────────── Tarifs : provenance et suggestions ─────────────

const price = (value: number | null | undefined) => (value == null ? '—' : formatUnitPrice(value))

function priceSourceLabel(model: any, pricesAsOf = ''): string {
  if (model.in == null || model.out == null) return t('settings.priceSource.none')
  switch (model.priceSource) {
    case 'catalog': return t('settings.priceSource.catalog', { date: formatDay(pricesAsOf || model.priceUpdatedAt) })
    case 'openrouter': return t('settings.priceSource.openrouter', { date: formatDay(model.priceUpdatedAt) })
    case 'manual': return t('settings.priceSource.manual', { date: formatDay(model.priceUpdatedAt) })
    case 'local': return t('settings.priceSource.local')
    default: return ''
  }
}

const sourceName = (source: string) => t(`settings.priceSourceName.${source}`)

function applyHint(model: any) {
  Object.assign(model, { in: model.priceHint.in, out: model.priceHint.out, cacheRead: model.priceHint.cacheRead })
}

// ───────────── Comparatif ─────────────

async function loadComparison() {
  comparison.value = await api('/models/compare')
}

const sortedRows = computed(() => [...(comparison.value?.rows ?? [])].sort((a: any, b: any) => {
  const tier = (row: any) => (row.tier ? TIER_ORDER.indexOf(row.tier) : TIER_ORDER.length)
  return tier(a) - tier(b) || (a.typicalCost ?? Infinity) - (b.typicalCost ?? Infinity) || a.label.localeCompare(b.label)
}))

/** Modèle disponible le moins cher de chaque niveau. */
const cheapest = computed(() => {
  const best = new Map<string, any>()
  for (const row of comparison.value?.rows ?? []) {
    if (!row.available || row.typicalCost == null || !row.tier) continue
    const current = best.get(row.tier)
    if (!current || row.typicalCost < current.typicalCost) best.set(row.tier, row)
  }
  return new Set([...best.values()].map(row => row.key))
})

function observedLine(observed: any): string {
  const parts = [t('settings.compare.runs', { n: observed.runs })]
  if (observed.avgCost != null) parts.push(t('settings.compare.avgCost', { cost: formatUnitPrice(observed.avgCost) }))
  if (observed.avgDurationMs != null) parts.push(formatDuration(Math.round(observed.avgDurationMs)))
  if (observed.failed) parts.push(t('settings.compare.failures', { rate: Math.round((observed.failed / observed.runs) * 100) }))
  return parts.join(' · ')
}

function qualityLine(observed: any): string {
  const parts = []
  if (observed.rating != null) parts.push(t('settings.compare.ratingUser', { score: formatNumber(observed.rating) }))
  if (observed.autoScore != null) parts.push(t('settings.compare.ratingAuto', { score: formatNumber(observed.autoScore) }))
  return parts.join(' · ')
}

function openProviderOf(row: any) {
  const provider = data.value.providers.find((p: any) => p.id === row.provider)
  if (provider) open(provider)
}

watch(tab, (value) => {
  if (value === 'compare') loadComparison()
}, { immediate: true })

async function removeKey() {
  await api(`/providers/${selected.value.id}`, { method: 'PATCH', body: { apiKey: '', enabled: false } })
  await Promise.all([load(), refresh()])
}


async function saveIdentity() {
  await api('/business', { method: 'PATCH', body: identity.value })
  await refresh()
  toast(t('settings.identitySaved'), 'success')
}

async function deleteBusiness() {
  await api('/business', { method: 'DELETE', query: { confirm: confirmDelete.value } })
  confirmDelete.value = ''
  await refresh()
  toast(t('settings.deleted'), 'success')
  navigateTo(state.value?.businesses.length ? '/' : '/onboarding')
}

onMounted(load)
watch(currentId, load)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.settings')" :subtitle="t(can('admin') ? 'settings.subtitle' : 'settings.memberSubtitle')" />
    <EmptyState v-if="!state?.businesses.length && !can('admin')" class="mb-5" :title="t('team.noBusiness')" :text="t('team.noBusinessText')" />
    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'preferences'">
      <section class="card max-w-3xl p-5">
        <h2 class="text-sm font-semibold">{{ t('settings.language.title') }}</h2>
        <p class="muted mt-1 mb-4 text-sm">{{ t('settings.language.hint') }}</p>
        <div class="grid gap-2 sm:grid-cols-3" role="radiogroup" :aria-label="t('settings.language.title')">
          <button
            v-for="item in LOCALES"
            :key="item.code"
            type="button"
            role="radio"
            :aria-checked="locale === item.code"
            :aria-label="item.name"
            class="flex items-center justify-between gap-2 rounded-lg border px-4 py-3 text-start transition"
            :class="locale === item.code ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'"
            @click="changeLocale(item.code)"
          >
            <span>
              <span class="block text-sm font-semibold" :lang="item.code" :dir="item.dir">{{ item.name }}</span>
              <span class="muted block text-xs">{{ languageLabel(item.code) }}<template v-if="item.dir === 'rtl'"> · {{ t('settings.language.rtl') }}</template></span>
            </span>
            <Check v-if="locale === item.code" class="size-4 shrink-0 text-brand-600" />
          </button>
        </div>
        <p class="muted mt-4 text-xs">{{ t('settings.language.contentHint') }}</p>
      </section>
    </template>

    <AccountPanel v-else-if="tab === 'account'" />
    <TeamPanel v-else-if="tab === 'team'" />
    <LicensePanel v-else-if="tab === 'license'" />

    <template v-else-if="tab === 'models'">
      <RoutingPanel ref="routingPanel" class="mb-6" @open-provider="openProviderById" @open-tab="tab = $event" />

      <!-- Recherche sémantique dans la mémoire -->
      <section v-if="embeddings" class="card mb-6 p-4">
        <h2 class="text-sm font-semibold">{{ t('settings.search.title') }}</h2>
        <p class="muted mb-3 text-sm">{{ t('settings.search.hint') }}</p>
        <div class="grid gap-4 md:grid-cols-2">
          <div>
            <label class="label" for="embedding-model">{{ t('settings.search.model') }}</label>
            <select id="embedding-model" class="input" :value="embeddingValue" @change="setEmbedding(($event.target as HTMLSelectElement).value)">
              <option value="auto">{{ t('settings.search.auto') }}</option>
              <option v-for="option in embeddings.options" :key="option.ref" :value="option.ref" :disabled="!option.ready">
                {{ option.ready ? option.label : t('settings.search.needsKey', { label: option.label }) }} — {{ providerName(option.provider) }}
              </option>
              <option value="local">{{ t('settings.search.local') }}</option>
              <option value="__other">{{ t('settings.search.other') }}</option>
            </select>
            <div v-if="embeddingValue === '__other'" class="mt-2 flex gap-2">
              <input v-model="otherEmbedding" class="input font-mono text-xs" dir="ltr" placeholder="custom:my-embedding-model" :aria-label="t('settings.search.otherLabel')" @keydown.enter="saveOtherEmbedding">
              <button class="btn" type="button" @click="saveOtherEmbedding">{{ t('actions.save') }}</button>
            </div>
            <p v-if="embeddingValue === '__other'" class="muted mt-1 text-xs">{{ t('settings.search.otherHint') }}</p>
            <p class="mt-2 text-xs" :class="embeddings.current.fallback ? 'text-amber-600 dark:text-amber-400' : 'muted'">
              <template v-if="embeddings.current.fallback">{{ t('settings.search.fallback') }}</template>
              <template v-else>{{ t('settings.search.current', { label: embeddings.current.label }) }}</template>
            </p>
            <p v-if="!embeddings.current.semantic && !embeddings.current.fallback" class="muted mt-1 text-xs">{{ t('settings.search.keywordOnly') }}</p>
          </div>
          <div v-if="index" class="rounded-lg p-3" style="background: var(--surface-2)">
            <p class="text-sm font-semibold">{{ t('settings.search.index', { name: business?.name ?? '' }) }}</p>
            <p class="mt-1 text-sm">
              {{ t('settings.search.indexStats', { ready: index.ready, total: index.total }) }}
              <span v-if="indexing" class="muted"> · {{ t('settings.search.indexing') }}</span>
            </p>
            <p class="muted mt-1 text-xs">{{ kindCounts }}</p>
            <p v-if="index.lastSync" class="muted mt-1 text-xs">{{ t('settings.search.lastSync', { when: timeAgo(index.lastSync) }) }}<template v-if="index.cost"> · {{ t('settings.search.cost', { cost: formatCost(index.cost) }) }}</template></p>
            <p v-if="index.lastError" class="mt-1 text-xs text-red-600 dark:text-red-400" dir="auto">{{ t('settings.search.error', { error: index.lastError }) }}</p>
            <button class="btn mt-3 !py-1 text-xs" type="button" @click="rebuild"><RefreshCw class="size-3.5" /> {{ t('settings.search.rebuild') }}</button>
          </div>
        </div>
      </section>

      <ProviderBalances class="mb-6" />

      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="provider in data.providers" :key="provider.id" class="card p-4 text-start transition hover:border-brand-400" @click="open(provider)">
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-semibold">{{ provider.name }}</p>
            <StatusBadge v-if="ready(provider)" :label="t('status.enabled')" tone="green" />
            <StatusBadge v-else-if="provider.hasKey" :label="t('settings.keyInactive')" tone="amber" />
            <StatusBadge v-else :label="t('settings.notConfigured')" tone="gray" />
          </div>
          <p class="muted mt-1 line-clamp-2 text-xs">{{ provider.note }}</p>
          <p class="muted mt-2 text-xs"><template v-if="provider.embeddingsOnly">{{ t('settings.embeddingsOnly', { n: provider.embeddings.length }) }}</template><template v-else>{{ t('settings.modelCount', { n: provider.models.length }) }}</template><template v-if="provider.keyPreview"> · {{ t('settings.keyShort', { key: provider.keyPreview }) }}</template><template v-else-if="provider.keyFromEnv"> · {{ t('settings.keyEnv', { name: provider.envKey }) }}</template></p>
        </button>
      </div>
    </template>

    <template v-else-if="tab === 'compare'">
      <section class="card p-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="max-w-3xl">
            <h2 class="text-sm font-semibold">{{ t('settings.compare.title') }}</h2>
            <p class="muted text-sm">{{ t('settings.compare.hint') }}</p>
          </div>
          <button class="btn !py-1 text-xs" type="button" @click="loadComparison"><RefreshCw class="size-3.5" /> {{ t('settings.compare.refresh') }}</button>
        </div>
        <p v-if="comparison" class="mt-3 rounded-lg px-3 py-2 text-xs" style="background: var(--surface-2)">
          <template v-if="comparison.profile.measured">{{ t('settings.compare.profile', { input: formatTokens(comparison.profile.input), output: formatTokens(comparison.profile.output), n: comparison.profile.runs }) }}</template>
          <template v-else>{{ t('settings.compare.profileDefault', { input: formatTokens(comparison.profile.input), output: formatTokens(comparison.profile.output) }) }}</template>
        </p>
        <p v-if="comparison && !comparison.rows.length" class="muted mt-4 text-sm">{{ t('settings.compare.empty') }}</p>
        <div v-else-if="comparison" class="mt-3 overflow-x-auto">
          <table class="w-full min-w-[60rem] text-sm">
            <thead>
              <tr class="muted text-start text-[11px]">
                <th class="py-1.5 pe-3 text-start font-medium">{{ t('settings.compare.columns.model') }}</th>
                <th class="pe-3 text-start font-medium">{{ t('settings.compare.columns.tier') }}</th>
                <th class="pe-3 text-end font-medium">{{ t('settings.compare.columns.input') }}</th>
                <th class="pe-3 text-end font-medium">{{ t('settings.compare.columns.output') }}</th>
                <th class="pe-3 text-end font-medium">{{ t('settings.compare.columns.cache') }}</th>
                <th class="pe-3 text-end font-medium">{{ t('settings.compare.columns.context') }}</th>
                <th class="pe-3 text-end font-medium">{{ t('settings.compare.columns.typical') }}</th>
                <th class="pe-3 text-start font-medium">{{ t('settings.compare.columns.observed') }}</th>
                <th class="text-start font-medium">{{ t('settings.compare.columns.source') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in sortedRows" :key="row.key" class="row-sep align-top" :class="row.available ? '' : 'opacity-60'">
                <td class="py-2 pe-3">
                  <button type="button" class="text-start font-medium hover:underline" dir="ltr" @click="openProviderOf(row)">{{ row.label }}</button>
                  <p class="muted text-[11px]">{{ row.providerName }}<template v-if="!row.available"> · {{ t('settings.compare.unavailable') }}</template></p>
                  <p v-if="row.chosenFor?.length || row.fallbackFor?.length" class="mt-1 flex flex-wrap gap-1">
                    <span v-if="row.chosenFor?.length" class="rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-medium text-brand-700 dark:text-brand-300">{{ t('settings.compare.chosenFor', { tiers: row.chosenFor.map((tier: string) => tierLabel(tier)).join(', ') }) }}</span>
                    <span v-if="row.fallbackFor?.length" class="muted rounded-full px-2 py-0.5 text-[10px]" style="background: var(--surface-2)">{{ t('settings.compare.fallbackFor', { tiers: row.fallbackFor.map((tier: string) => tierLabel(tier)).join(', ') }) }}</span>
                  </p>
                </td>
                <td class="py-2 pe-3 text-xs">{{ row.tier ? tierLabel(row.tier) : '—' }}</td>
                <td class="whitespace-nowrap py-2 pe-3 text-end tabular-nums">{{ price(row.in) }}</td>
                <td class="whitespace-nowrap py-2 pe-3 text-end tabular-nums">{{ price(row.out) }}</td>
                <td class="muted whitespace-nowrap py-2 pe-3 text-end tabular-nums" :title="row.cacheEstimated ? t('settings.compare.cacheEstimated') : undefined">{{ row.cacheEstimated ? '≈ ' : '' }}{{ price(row.cacheRead) }}</td>
                <td class="muted py-2 pe-3 text-end tabular-nums">{{ row.context ? formatTokens(row.context) : '—' }}</td>
                <td class="py-2 pe-3 text-end">
                  <span v-if="row.typicalCost != null" class="font-semibold tabular-nums">{{ formatUnitPrice(row.typicalCost) }}</span>
                  <span v-else class="text-xs text-amber-600 dark:text-amber-400">{{ t('settings.compare.missingPrice') }}</span>
                  <p v-if="cheapest.has(row.key)" class="text-[11px] text-emerald-600 dark:text-emerald-400">{{ t('settings.compare.cheapest') }}</p>
                </td>
                <td class="py-2 pe-3 text-xs">
                  <template v-if="row.observed">
                    <p>{{ observedLine(row.observed) }}</p>
                    <p v-if="qualityLine(row.observed)" class="muted">{{ qualityLine(row.observed) }}</p>
                  </template>
                  <span v-else class="muted">{{ t('settings.compare.noRuns') }}</span>
                  <p v-if="row.results" :class="row.results.verdict === 'better' ? 'text-emerald-600 dark:text-emerald-400' : row.results.verdict === 'worse' ? 'text-red-500' : 'muted'">{{ resultsText(t, row.results) }}</p>
                </td>
                <td class="muted py-2 text-xs">
                  {{ priceSourceLabel(row, row.pricesAsOf) }}
                  <p v-if="row.priceHint" class="text-amber-600 dark:text-amber-400">{{ t('settings.priceHint', { source: sourceName(row.priceHint.source), in: price(row.priceHint.in), out: price(row.priceHint.out) }) }}</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="muted mt-3 text-xs">{{ t('settings.compare.note', { days: comparison?.days ?? 90 }) }}</p>
      </section>
    </template>

    <template v-else-if="tab === 'business'">
      <div v-if="identity" class="card max-w-3xl space-y-3 p-5">
        <h2 class="text-sm font-semibold">{{ t('settings.identityOf', { name: business?.name }) }}</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          <div v-for="key in FIELDS" :key="key"><label class="label" :for="`identity-${key}`">{{ t(`settings.fields.${key}`) }}</label><input :id="`identity-${key}`" v-model="identity[key]" class="input"></div>
          <div>
            <label class="label" for="identity-language">{{ t('settings.fields.language') }}</label>
            <select id="identity-language" v-model="identity.language" class="input">
              <option v-for="code in BUSINESS_LANGUAGES" :key="code" :value="code">{{ languageLabel(code) }}</option>
            </select>
          </div>
        </div>
        <div v-for="key in LONG" :key="key"><label class="label" :for="`identity-${key}`">{{ t(`settings.fields.${key}`) }}</label><textarea :id="`identity-${key}`" v-model="identity[key]" class="input" rows="2" dir="auto" /></div>
        <p class="muted text-xs">{{ t('settings.languageHint') }}</p>
        <div class="flex justify-end"><button class="btn btn-primary" @click="saveIdentity">{{ t('actions.save') }}</button></div>
      </div>
      <div v-if="world" class="card mt-5 flex max-w-3xl flex-wrap items-center gap-4 p-5">
        <div class="min-w-0 flex-1 basis-64">
          <h2 class="text-sm font-semibold">{{ t('world.panel.title') }}</h2>
          <p class="muted mt-1 text-sm">{{ world.simulated ? t('world.panel.text', { n: world.simulated }) : t('world.panel.none') }}</p>
        </div>
        <button v-if="world.simulated" class="btn" @click="clearWorld"><Trash2 class="size-4" /> {{ t('world.clear.label') }}</button>
      </div>
      <div v-if="identity && can('admin')" class="card mt-5 max-w-3xl border-red-500/40 p-5">
        <h2 class="text-sm font-semibold text-red-600 dark:text-red-400">{{ t('settings.deleteTitle') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('settings.deleteText', { code: identity.code }) }}</p>
        <label class="label mt-3" for="confirm-delete">{{ t('settings.deleteLabel') }}</label>
        <div class="flex gap-2">
          <input id="confirm-delete" v-model="confirmDelete" class="input max-w-xs" dir="ltr">
          <button class="btn btn-danger" :disabled="confirmDelete !== identity.code" @click="deleteBusiness"><Trash2 class="size-4" /> {{ t('actions.delete') }}</button>
        </div>
      </div>
    </template>

    <template v-else>
      <div v-if="settings" class="card max-w-3xl space-y-3 p-5 text-sm">
        <p><span class="muted">{{ t('settings.workspace.version') }}</span> {{ settings.workspace.version }}</p>
        <p><span class="muted">{{ t('settings.workspace.folder') }}</span> <code class="break-all" dir="ltr">{{ settings.workspace.home }}</code></p>
        <ul class="muted list-disc space-y-1 ps-5">
          <li><code dir="ltr">data/operia.db</code> — {{ t('settings.workspace.db') }}</li>
          <li><code dir="ltr">data/database.json</code> — {{ t('settings.workspace.dbConfig') }}</li>
          <li><code dir="ltr">businesses/&lt;code&gt;/memory/*.md</code> — {{ t('settings.workspace.memory') }}</li>
          <li><code dir="ltr">businesses/&lt;code&gt;/outputs/</code> — {{ t('settings.workspace.outputs') }}</li>
          <li><code dir="ltr">data/.secret</code> — {{ t('settings.workspace.secret') }}</li>
          <li><code dir="ltr">data/team.json</code> — {{ t('settings.workspace.team') }}</li>
          <li><code dir="ltr">data/license.json</code> — {{ t('settings.workspace.license') }}</li>
        </ul>
        <p class="muted">{{ t('settings.workspace.local') }}</p>
      </div>
      <AccessPanel v-if="!me.id" class="mt-5" />
      <UpdatesPanel class="mt-5" />
      <DatabasePanel class="mt-5" />
    </template>

    <Modal :open="Boolean(selected)" size="xl" :title="selected?.name" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <p class="muted text-sm">{{ selected.note }}</p>

        <div v-if="selected.kind !== 'simulation'" class="grid gap-3 sm:grid-cols-2">
          <div v-if="!selected.keyless || selected.id === 'custom'">
            <label class="label" for="provider-key">{{ t('settings.apiKey') }}<span v-if="selected.keyPreview"> — {{ t('settings.currentKey', { key: selected.keyPreview }) }}</span></label>
            <input id="provider-key" v-model="form.apiKey" type="password" class="input" dir="ltr" autocomplete="off" :placeholder="selected.hasKey ? t('connectors.keepKey') : t('settings.pasteKey')">
            <p class="muted mt-1 text-xs">{{ t('settings.keyHint') }}<template v-if="selected.envKey">{{ ` ${t('settings.envHint', { name: selected.envKey })}` }}</template></p>
          </div>
          <div v-if="selected.kind === 'openai-compat'">
            <label class="label" for="provider-url">{{ t('settings.apiUrl') }}</label>
            <input id="provider-url" v-model="form.baseUrl" class="input" dir="ltr" placeholder="https://…/v1">
          </div>
        </div>

        <div v-if="selected.embeddings?.length">
          <p class="label">{{ t('settings.embeddingModels') }}</p>
          <p class="muted text-sm">{{ selected.embeddings.map((m: any) => m.label).join(' · ') }}</p>
        </div>

        <div v-if="!selected.embeddingsOnly">
          <div class="mb-1 flex items-center justify-between">
            <p class="label !mb-0">{{ t('settings.models') }}</p>
            <button v-if="selected.kind === 'openai-compat'" class="btn !py-1 text-xs" @click="form.models.push({ id: '', label: '', tier: 'balanced', in: null, out: null })"><Plus class="size-3.5" /> {{ t('actions.add') }}</button>
          </div>
          <p v-if="!form.models.length" class="muted rounded-lg border border-dashed p-3 text-sm" style="border-color: var(--border)">{{ t('settings.noModel') }}</p>
          <div v-else class="max-h-72 overflow-y-auto rounded-lg border" style="border-color: var(--border)">
            <div class="muted sticky top-0 z-10 flex flex-wrap items-center gap-2 px-3 py-1.5 text-[11px] font-medium" style="background: var(--surface-2)">
              <span class="w-56">{{ t('settings.columns.id') }}</span>
              <span class="w-36">{{ t('settings.columns.tier') }}</span>
              <span class="w-24">{{ t('settings.columns.in') }}</span>
              <span class="w-24">{{ t('settings.columns.out') }}</span>
              <span class="w-24">{{ t('settings.columns.cache') }}</span>
            </div>
            <div v-for="(model, index) in form.models" :key="index" class="row-sep flex flex-wrap items-center gap-2 px-3 py-2">
              <input v-model="model.id" class="input !w-56 !py-1 font-mono text-xs" dir="ltr" :aria-label="t('settings.columns.idOf', { n: Number(index) + 1 })" :readonly="selected.kind !== 'openai-compat'" @change="model.label ||= model.id">
              <select v-model="model.tier" class="input !w-36 !py-1 text-xs" :aria-label="t('settings.columns.tierOf', { model: model.id })">
                <option v-for="tier in data.tierOrder" :key="tier" :value="tier">{{ tierLabel(tier) }}</option>
              </select>
              <input v-model.number="model.in" type="number" step="0.01" min="0" class="input !w-24 !py-1 text-xs" :aria-label="t('settings.columns.inOf', { model: model.id })">
              <input v-model.number="model.out" type="number" step="0.01" min="0" class="input !w-24 !py-1 text-xs" :aria-label="t('settings.columns.outOf', { model: model.id })">
              <input v-model.number="model.cacheRead" type="number" step="0.001" min="0" class="input !w-24 !py-1 text-xs" :aria-label="t('settings.columns.cacheOf', { model: model.id })" :placeholder="typeof model.in === 'number' ? `≈ ${Math.round(model.in * 10) / 100}` : ''">
              <button v-if="selected.kind === 'openai-compat'" class="btn btn-ghost ms-auto !p-1" :aria-label="t('actions.remove')" @click="form.models.splice(index, 1)"><Trash2 class="size-3.5" /></button>
              <p class="muted w-full text-[11px]">
                {{ priceSourceLabel(model, selected.pricesAsOf) }}
                <template v-if="model.priceHint">
                  · <span class="text-amber-600 dark:text-amber-400">{{ t('settings.priceHint', { source: sourceName(model.priceHint.source), in: price(model.priceHint.in), out: price(model.priceHint.out) }) }}</span>
                  <button type="button" class="ms-1 underline" @click="applyHint(model)">{{ t('settings.applyHint') }}</button>
                </template>
              </p>
            </div>
          </div>
          <p v-if="selected.kind === 'openai-compat' && form.models.length" class="muted mt-1 text-xs">{{ t('settings.tierGuess') }}</p>
          <p v-if="form.models.length" class="muted mt-1 text-xs">{{ t('settings.priceEmptyHint') }}</p>
        </div>
      </div>
      <template #footer>
        <button v-if="selected?.keyPreview" class="btn btn-ghost me-auto text-red-500" @click="removeKey">{{ t('settings.removeKey') }}</button>
        <button v-if="selected?.kind !== 'simulation'" class="btn" :disabled="busy" @click="test"><RefreshCw class="size-4" /> {{ t('settings.test') }}</button>
        <button class="btn" :disabled="busy" @click="save({ enabled: !selected.enabled })">{{ selected?.enabled ? t('actions.disable') : t('actions.enable') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="save()"><Check class="size-4" /> {{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
</template>
