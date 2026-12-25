<script setup lang="ts">
import { ArrowDownRight, ArrowUpRight, Gauge, Minus, Plus, Trash2 } from 'lucide-vue-next'

// Indicateurs du business : calculés automatiquement à partir des faits (pipeline,
// emails, publications, résultats mesurés) ou saisis (chiffre d'affaires, MRR…).
const props = defineProps<{ indicators: any[], measures: string[] }>()
const emit = defineEmits<{ changed: [] }>()
const { api, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()

const PERIODS = ['week', 'month', 'quarter']
const SNAPSHOTS = ['pipeline_active', 'close_rate']
const today = () => new Date().toISOString().slice(0, 10)

const selected = ref<any>(null)
const entry = ref({ value: '', at: today(), note: '' })
const creating = ref<any>(null)
const busy = ref(false)

// Le tableau de bord se recharge après chaque modification : on garde la fiche ouverte à jour.
watch(() => props.indicators, (list) => {
  if (selected.value) {
    const fresh = list.find(i => i.id === selected.value.indicator.id)
    if (fresh) selected.value.indicator = fresh
  }
})

const trend = (indicator: any) => {
  if (indicator.value === null || indicator.previous === null) return null
  const delta = indicator.value - indicator.previous
  return { delta, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat' }
}
const deltaText = (indicator: any, delta: number) => {
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : ''
  if (indicator.format === 'rate') return t('indicators.points', { n: `${sign}${formatNumber(Math.abs(delta) * 100, 0)}` })
  return `${sign}${formatMeasure(Math.abs(delta), indicator.format === 'count' ? 'count' : 'decimal')}`
}
const caption = (indicator: any) => {
  if (indicator.source === 'manual') return indicator.at ? t('indicators.enteredOn', { date: formatDay(indicator.at) }) : t('indicators.noValue')
  if (SNAPSHOTS.includes(indicator.measure)) return t('indicators.now')
  return t(`indicators.window.${indicator.period}`)
}

function open(indicator: any) {
  selected.value = { indicator, measure: indicator.measure ?? '', period: indicator.period, metric: indicator.metric, collect: indicator.collect, collectHint: indicator.collectHint }
  entry.value = { value: '', at: today(), note: '' }
}

async function saveLink() {
  const draft = selected.value
  busy.value = true
  try {
    await api(`/indicators/${draft.indicator.id}/link`, { method: 'PUT', body: { measure: draft.measure || null, period: draft.period, metric: draft.metric, collect: Boolean(draft.collect), collectHint: draft.collectHint ?? '' } })
    toast(t('indicators.saved'), 'success')
    selected.value = null
    emit('changed')
  }
  finally {
    busy.value = false
  }
}

async function addValue() {
  busy.value = true
  try {
    await api(`/indicators/${selected.value.indicator.id}/values`, { method: 'POST', body: entry.value })
    entry.value = { value: '', at: today(), note: '' }
    toast(t('indicators.recorded'), 'success')
    emit('changed')
  }
  finally {
    busy.value = false
  }
}

async function removeValue(id: string) {
  if (!(await confirm({ title: t('confirms.value.title'), text: t('confirms.value.text'), label: t('confirms.value.label'), danger: true }))) return
  await api(`/indicators/values/${id}`, { method: 'DELETE' })
  emit('changed')
}

// Suggestions : indicateurs SEO lus dans Search Console ou Analytics par les connecteurs.
const PRESETS = ['organicClicks', 'searchImpressions', 'searchPosition', 'organicSessions', 'websiteLeads']
const blank = () => ({ name: '', metric: '', measure: '', period: 'month', collect: false, collectHint: '' })
function usePreset(key: string) {
  creating.value = { ...blank(), name: t(`indicators.presets.${key}.name`), metric: t(`indicators.presets.${key}.metric`), collect: true, collectHint: t(`indicators.presets.${key}.hint`) }
}

async function create() {
  const draft = creating.value
  if (!draft.name.trim()) return toast(t('indicators.nameRequired'), 'error')
  await api('/entities', { method: 'POST', body: { type: 'kpi', name: draft.name.trim(), summary: '', data: { metric: draft.metric, measure: draft.measure || null, period: draft.period, ...(!draft.measure && draft.collect ? { collect: true, collectHint: draft.collectHint } : {}) } } })
  creating.value = null
  emit('changed')
}
</script>

<template>
  <section class="card">
    <div class="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
      <h2 class="flex items-center gap-1.5 text-sm font-semibold"><Gauge class="size-4 text-brand-500" /> {{ t('indicators.title') }}</h2>
      <button v-if="can('contributor')" class="btn btn-ghost !px-2 !py-1 text-xs" @click="creating = blank()"><Plus class="size-3.5" /> {{ t('indicators.add') }}</button>
    </div>
    <p class="muted px-4 pt-0.5 text-xs">{{ t('indicators.subtitle') }}</p>
    <p v-if="!indicators.length" class="muted px-4 py-4 text-sm">{{ t('indicators.empty') }}</p>
    <div v-else class="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
      <button v-for="indicator in indicators" :key="indicator.id" class="rounded-lg border p-3 text-start transition hover:border-brand-400" style="border-color: var(--border)" @click="open(indicator)">
        <div class="flex items-start gap-2">
          <p class="line-clamp-2 min-w-0 flex-1 text-xs font-medium" :title="indicator.name">{{ indicator.name }}</p>
          <span class="badge shrink-0 !text-[10px]" :class="indicator.source === 'auto' ? '!bg-brand-500/10 !text-brand-600 dark:!text-brand-300' : ''">{{ t(`indicators.source.${indicator.source}`) }}</span>
        </div>
        <div class="mt-1.5 flex items-end justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xl font-semibold tabular-nums">{{ formatMeasure(indicator.value, indicator.format) }}</p>
            <p v-if="indicator.source === 'manual' && indicator.metric" class="muted truncate text-[11px]">{{ indicator.metric }}</p>
          </div>
          <Sparkline :values="indicator.series" class="shrink-0" :class="indicator.source === 'auto' ? 'text-brand-500' : 'text-slate-400'" />
        </div>
        <div class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
          <span class="muted">{{ caption(indicator) }}</span>
          <span
            v-if="trend(indicator)"
            class="inline-flex items-center gap-0.5 font-medium"
            :class="indicator.source === 'auto' ? (trend(indicator)!.direction === 'up' ? 'text-emerald-600' : trend(indicator)!.direction === 'down' ? 'text-red-500' : 'muted') : 'muted'"
          >
            <ArrowUpRight v-if="trend(indicator)!.direction === 'up'" class="size-3" />
            <ArrowDownRight v-else-if="trend(indicator)!.direction === 'down'" class="size-3" />
            <Minus v-else class="size-3" />
            {{ deltaText(indicator, trend(indicator)!.delta) }}
          </span>
          <span v-if="indicator.stale" class="font-medium text-amber-600">{{ t('indicators.toUpdate') }}</span>
        </div>
      </button>
    </div>

    <Modal :open="Boolean(selected)" size="md" :title="selected?.indicator.name ?? ''" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <p v-if="selected.indicator.summary" class="muted text-xs">{{ selected.indicator.summary }}</p>

        <!-- Saisie d'une valeur : indicateur sans mesure automatique -->
        <div v-if="!selected.measure && selected.indicator.source === 'manual'" class="rounded-lg p-3" style="background: var(--surface-2)">
          <p class="text-sm font-medium">{{ t('indicators.newValue') }}</p>
          <div class="mt-2 grid grid-cols-2 gap-3">
            <div><label class="label" for="kpi-value">{{ t('indicators.value') }}{{ selected.indicator.metric ? ` (${selected.indicator.metric})` : '' }}</label><input id="kpi-value" v-model="entry.value" type="number" step="any" class="input"></div>
            <div><label class="label" for="kpi-at">{{ t('indicators.at') }}</label><input id="kpi-at" v-model="entry.at" type="date" class="input"></div>
          </div>
          <label class="label mt-2" for="kpi-note">{{ t('indicators.note') }}</label>
          <input id="kpi-note" v-model="entry.note" class="input">
          <div class="mt-2 flex justify-end"><button v-if="can('contributor')" class="btn btn-primary !py-1 text-xs" :disabled="busy || entry.value === ''" @click="addValue">{{ t('indicators.record') }}</button></div>
          <p class="muted mt-2 text-xs">{{ t('indicators.otherWays') }}</p>
        </div>

        <div v-if="selected.indicator.values.length && selected.indicator.source === 'manual'">
          <p class="label">{{ t('indicators.history') }}</p>
          <ul class="space-y-1">
            <li v-for="value in selected.indicator.values" :key="value.id" class="flex items-center gap-2 text-sm">
              <span class="w-24 shrink-0 tabular-nums">{{ formatMeasure(value.value, 'manual') }}</span>
              <span class="muted text-xs">{{ formatDay(value.at) }}</span>
              <span class="muted min-w-0 flex-1 truncate text-xs">{{ value.note }}</span>
              <span class="muted text-[11px]">{{ t(`indicators.valueSource.${value.source}`) }}</span>
              <button v-if="can('contributor')" class="btn btn-ghost !p-1" :aria-label="t('actions.delete')" @click="removeValue(value.id)"><Trash2 class="size-3.5" /></button>
            </li>
          </ul>
        </div>

        <div class="border-t pt-3" style="border-color: var(--border)">
          <p class="text-sm font-medium">{{ t('indicators.howMeasured') }}</p>
          <div class="mt-2 grid grid-cols-2 gap-3">
            <div class="col-span-2">
              <label class="label" for="kpi-measure">{{ t('indicators.measure') }}</label>
              <select id="kpi-measure" v-model="selected.measure" class="input">
                <option value="">{{ t('indicators.manual') }}</option>
                <option v-for="measure in measures" :key="measure" :value="measure">{{ t(`indicators.measures.${measure}.label`) }}</option>
              </select>
              <p class="muted mt-1 text-xs">{{ selected.measure ? t(`indicators.measures.${selected.measure}.hint`) : t('indicators.manualHint') }}</p>
            </div>
            <div v-if="selected.measure && !SNAPSHOTS.includes(selected.measure)">
              <label class="label" for="kpi-period">{{ t('indicators.period') }}</label>
              <select id="kpi-period" v-model="selected.period" class="input">
                <option v-for="period in PERIODS" :key="period" :value="period">{{ t(`indicators.window.${period}`) }}</option>
              </select>
            </div>
            <div v-if="!selected.measure">
              <label class="label" for="kpi-unit">{{ t('indicators.unit') }}</label>
              <input id="kpi-unit" v-model="selected.metric" class="input" :placeholder="t('indicators.unitPlaceholder')">
            </div>
          </div>
          <!-- Relevé automatique par les connecteurs (indicateur saisi) -->
          <div v-if="!selected.measure" class="mt-3">
            <label class="flex items-center gap-2 text-sm"><input v-model="selected.collect" type="checkbox"> {{ t('collect.indicatorLabel') }}</label>
            <template v-if="selected.collect">
              <label class="label mt-2" for="kpi-hint">{{ t('collect.hintLabel') }}</label>
              <input id="kpi-hint" v-model="selected.collectHint" class="input" :placeholder="t('collect.hintPlaceholder')">
              <p class="muted mt-1 text-xs">{{ t('collect.indicatorHelp') }}</p>
            </template>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn" @click="selected = null">{{ t('actions.close') }}</button>
        <button v-if="can('contributor')" class="btn btn-primary" :disabled="busy" @click="saveLink">{{ t('actions.save') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(creating)" size="md" :title="t('indicators.add')" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div>
          <p class="label">{{ t('indicators.presets.title') }}</p>
          <div class="flex flex-wrap gap-1.5">
            <button v-for="key in PRESETS" :key="key" type="button" class="btn !px-2 !py-1 text-xs" :class="creating.name === t(`indicators.presets.${key}.name`) ? 'btn-primary' : ''" @click="usePreset(key)">{{ t(`indicators.presets.${key}.name`) }}</button>
          </div>
          <p class="muted mt-1 text-xs">{{ t('indicators.presets.hint') }}</p>
        </div>
        <div><label class="label" for="new-kpi-name">{{ t('indicators.name') }}</label><input id="new-kpi-name" v-model="creating.name" class="input"></div>
        <div>
          <label class="label" for="new-kpi-measure">{{ t('indicators.measure') }}</label>
          <select id="new-kpi-measure" v-model="creating.measure" class="input">
            <option value="">{{ t('indicators.manual') }}</option>
            <option v-for="measure in measures" :key="measure" :value="measure">{{ t(`indicators.measures.${measure}.label`) }}</option>
          </select>
          <p class="muted mt-1 text-xs">{{ creating.measure ? t(`indicators.measures.${creating.measure}.hint`) : t('indicators.manualHint') }}</p>
        </div>
        <div v-if="creating.measure && !SNAPSHOTS.includes(creating.measure)">
          <label class="label" for="new-kpi-period">{{ t('indicators.period') }}</label>
          <select id="new-kpi-period" v-model="creating.period" class="input">
            <option v-for="period in PERIODS" :key="period" :value="period">{{ t(`indicators.window.${period}`) }}</option>
          </select>
        </div>
        <template v-else-if="!creating.measure">
          <div>
            <label class="label" for="new-kpi-unit">{{ t('indicators.unit') }}</label>
            <input id="new-kpi-unit" v-model="creating.metric" class="input" :placeholder="t('indicators.unitPlaceholder')">
          </div>
          <label class="flex items-center gap-2 text-sm"><input v-model="creating.collect" type="checkbox"> {{ t('collect.indicatorLabel') }}</label>
          <div v-if="creating.collect">
            <label class="label" for="new-kpi-hint">{{ t('collect.hintLabel') }}</label>
            <input id="new-kpi-hint" v-model="creating.collectHint" class="input" :placeholder="t('collect.hintPlaceholder')">
          </div>
        </template>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="create">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </section>
</template>
