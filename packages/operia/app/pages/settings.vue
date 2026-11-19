<script setup lang="ts">
import { Check, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'
import { LOCALES, type LocaleCode } from '~/i18n'

// Réglages : langue de l'interface, fournisseurs LLM et clés API, routage des
// modèles par niveau, identité du business, espace de travail.
const { api, currentId, business, refresh, toast, state, setLocale } = useApp()
const { t, locale } = useI18n()
const route = useRoute()

const tab = ref(String(route.query.tab ?? 'preferences'))
const data = ref<any>({ providers: [], routing: {}, tierOrder: [] })
const selected = ref<any>(null)
const form = ref<any>({})
const identity = ref<any>(null)
const settings = ref<any>(null)
const busy = ref(false)
const confirmDelete = ref('')

const tabs = computed(() => [
  { id: 'preferences', label: t('settings.tabs.preferences') },
  { id: 'models', label: t('settings.tabs.models') },
  { id: 'business', label: t('settings.tabs.business') },
  { id: 'workspace', label: t('settings.tabs.workspace') },
])
const ready = (p: any) => p.enabled && (p.hasKey || p.keyless)
const options = computed(() => data.value.providers.filter(ready).flatMap((p: any) => p.models.map((m: any) => ({ value: `${p.id}:${m.id}`, label: `${p.name} — ${m.label}`, tier: m.tier }))))
const FIELDS = ['name', 'brand', 'tagline', 'website', 'country'] as const
const LONG = ['activity', 'mission', 'vision', 'values'] as const
const BUSINESS_LANGUAGES = ['en', 'fr', 'ar', 'es', 'de']

async function load() {
  data.value = await api('/providers')
  settings.value = await api('/settings')
  if (currentId.value) identity.value = await api('/business')
  if (selected.value) open(data.value.providers.find((p: any) => p.id === selected.value.id))
}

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
    toast(result.ok ? t('settings.testOk', { n: result.models }) : result.message, result.ok ? 'success' : 'error')
    await Promise.all([load(), refresh()])
  }
  finally {
    busy.value = false
  }
}

async function removeKey() {
  await api(`/providers/${selected.value.id}`, { method: 'PATCH', body: { apiKey: '', enabled: false } })
  await Promise.all([load(), refresh()])
}

async function setRoute(tier: string, value: string) {
  data.value.routing = await api('/routing', { method: 'PUT', body: { ...data.value.routing, [tier]: value } })
  toast(t('settings.routingSaved'), 'success')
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
    <PageHeader :title="t('nav.settings')" :subtitle="t('settings.subtitle')" />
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

    <template v-else-if="tab === 'models'">
      <section class="card mb-6 p-4">
        <h2 class="text-sm font-semibold">{{ t('settings.routing') }}</h2>
        <p class="muted mb-3 text-sm">{{ t('settings.routingHint') }}</p>
        <div class="grid gap-3 md:grid-cols-3">
          <div v-for="tier in data.tierOrder" :key="tier" class="rounded-lg p-3" style="background: var(--surface-2)">
            <label class="block text-sm font-semibold" :for="`route-${tier}`">{{ tierLabel(tier) }}</label>
            <p class="muted mb-2 text-xs">{{ t(`tiers.${tier}.use`) }}</p>
            <select :id="`route-${tier}`" class="input" :value="data.routing[tier] ?? ''" @change="setRoute(tier, ($event.target as HTMLSelectElement).value)">
              <option value="">{{ t('settings.automatic') }}</option>
              <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}{{ option.tier === tier ? ' ★' : '' }}</option>
            </select>
          </div>
        </div>
        <p class="muted mt-2 text-xs">{{ t('settings.routingLegend') }}</p>
      </section>

      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="provider in data.providers" :key="provider.id" class="card p-4 text-start transition hover:border-brand-400" @click="open(provider)">
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-semibold">{{ provider.name }}</p>
            <StatusBadge v-if="ready(provider)" :label="t('status.enabled')" tone="green" />
            <StatusBadge v-else-if="provider.hasKey" :label="t('settings.keyInactive')" tone="amber" />
            <StatusBadge v-else :label="t('settings.notConfigured')" tone="gray" />
          </div>
          <p class="muted mt-1 line-clamp-2 text-xs">{{ provider.note }}</p>
          <p class="muted mt-2 text-xs">{{ t('settings.modelCount', { n: provider.models.length }) }}<template v-if="provider.keyPreview"> · {{ t('settings.keyShort', { key: provider.keyPreview }) }}</template><template v-else-if="provider.keyFromEnv"> · {{ t('settings.keyEnv', { name: provider.envKey }) }}</template></p>
        </button>
      </div>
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
      <div v-if="identity" class="card mt-5 max-w-3xl border-red-500/40 p-5">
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
          <li><code dir="ltr">businesses/&lt;code&gt;/memory/*.md</code> — {{ t('settings.workspace.memory') }}</li>
          <li><code dir="ltr">businesses/&lt;code&gt;/outputs/</code> — {{ t('settings.workspace.outputs') }}</li>
          <li><code dir="ltr">data/.secret</code> — {{ t('settings.workspace.secret') }}</li>
        </ul>
        <p class="muted">{{ t('settings.workspace.local') }}</p>
      </div>
    </template>

    <Modal :open="Boolean(selected)" size="xl" :title="selected?.name" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <p class="muted text-sm">{{ selected.note }}</p>

        <div v-if="selected.kind !== 'simulation'" class="grid gap-3 sm:grid-cols-2">
          <div v-if="!selected.keyless || selected.id === 'custom'">
            <label class="label" for="provider-key">{{ t('settings.apiKey') }}<span v-if="selected.keyPreview"> — {{ t('settings.currentKey', { key: selected.keyPreview }) }}</span></label>
            <input id="provider-key" v-model="form.apiKey" type="password" class="input" dir="ltr" autocomplete="off" :placeholder="selected.hasKey ? t('connectors.keepKey') : t('settings.pasteKey')">
            <p class="muted mt-1 text-xs">{{ t('settings.keyHint') }}<template v-if="selected.envKey"> {{ t('settings.envHint', { name: selected.envKey }) }}</template></p>
          </div>
          <div v-if="selected.kind === 'openai-compat'">
            <label class="label" for="provider-url">{{ t('settings.apiUrl') }}</label>
            <input id="provider-url" v-model="form.baseUrl" class="input" dir="ltr" placeholder="https://…/v1">
          </div>
        </div>

        <div>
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
            </div>
            <div v-for="(model, index) in form.models" :key="index" class="row-sep flex flex-wrap items-center gap-2 px-3 py-2">
              <input v-model="model.id" class="input !w-56 !py-1 font-mono text-xs" dir="ltr" :aria-label="t('settings.columns.idOf', { n: Number(index) + 1 })" :readonly="selected.kind !== 'openai-compat'" @change="model.label ||= model.id">
              <select v-model="model.tier" class="input !w-36 !py-1 text-xs" :aria-label="t('settings.columns.tierOf', { model: model.id })">
                <option v-for="tier in data.tierOrder" :key="tier" :value="tier">{{ tierLabel(tier) }}</option>
              </select>
              <input v-model.number="model.in" type="number" step="0.01" min="0" class="input !w-24 !py-1 text-xs" :aria-label="t('settings.columns.inOf', { model: model.id })">
              <input v-model.number="model.out" type="number" step="0.01" min="0" class="input !w-24 !py-1 text-xs" :aria-label="t('settings.columns.outOf', { model: model.id })">
              <button v-if="selected.kind === 'openai-compat'" class="btn btn-ghost ms-auto !p-1" :aria-label="t('actions.remove')" @click="form.models.splice(index, 1)"><Trash2 class="size-3.5" /></button>
            </div>
          </div>
          <p v-if="selected.kind === 'openai-compat' && form.models.length" class="muted mt-1 text-xs">{{ t('settings.tierGuess') }}</p>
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
