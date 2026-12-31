<script setup lang="ts">
import { Pencil, Play, Plus, TriangleAlert, Wallet } from 'lucide-vue-next'

// Budget du mois : dépense, plafond, prévision, missions en pause ; puis la vue de tous
// les business (utile dès qu'on en suit plusieurs, un par client).
const { api, currentId, select, toast } = useApp()
const { licensed, uncovered } = useLicense()
const { t } = useI18n()

const budget = ref<any>(null)
const overview = ref<any>(null)
const editing = ref<{ limit: string, alert: number, stop: boolean } | null>(null)
const busy = ref(false)

const width = (ratio: number | null) => `${Math.min(100, Math.max(ratio ? 1 : 0, (ratio ?? 0) * 100))}%`
const tone = computed(() => BUDGET_TONES[budget.value?.state ?? 'none']!)
const headline = computed(() => {
  const { state, blocked } = budget.value
  return t(`budget.states.${state === 'reached' && !blocked ? 'exceeded' : state}`)
})
const modelNames = computed(() => (budget.value?.unpriced ?? []).map((ref: string) => ref.split(':').slice(1).join(':')).join(', '))

async function load() {
  if (!currentId.value) return
  const [view, all] = await Promise.all([api('/budget'), api('/budgets')])
  budget.value = view
  overview.value = all
}

function edit() {
  editing.value = { limit: budget.value.limit === null ? '' : String(budget.value.limit), alert: budget.value.alert, stop: budget.value.stop }
}

async function save() {
  busy.value = true
  try {
    budget.value = await api('/budget', { method: 'PUT', body: editing.value })
    editing.value = null
    toast(t(budget.value.limit === null ? 'budget.removed' : 'budget.saved'), 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}

async function resume(mission: any) {
  busy.value = true
  try {
    await api(`/missions/${mission.id}/approve`, { method: 'POST' })
    toast(t('components.mission.continued'), 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}

onMounted(load)
watch(currentId, load)
useLive(['run.finished', 'budget.', 'mission.'], load, 1000)
</script>

<template>
  <div v-if="budget" class="mb-5 space-y-5">
    <section class="card p-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="flex flex-wrap items-center gap-2 text-sm font-semibold"><Wallet class="size-4 text-brand-500" /> {{ t('budget.title') }} <StatusBadge :label="headline" :tone="tone.badge" /></h2>
          <p class="mt-2 text-2xl font-semibold" :class="tone.text">{{ formatCost(budget.spent) }} <span v-if="budget.limit !== null" class="muted text-base font-normal">{{ t('dashboard.budgetOf', { limit: formatCost(budget.limit) }) }}</span></p>
        </div>
        <button v-if="can('manager') && (budget.limit !== null || licensed('budget'))" class="btn" :class="budget.limit === null ? 'btn-primary' : ''" @click="edit"><component :is="budget.limit === null ? Plus : Pencil" class="size-4" /> {{ t(budget.limit === null ? 'budget.set' : 'budget.edit') }}</button>
      </div>

      <template v-if="budget.limit !== null">
        <div class="relative mt-3 h-2.5 rounded-full" style="background: var(--surface-2)" role="progressbar" :aria-valuenow="Math.round(budget.ratio * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="t('budget.title')">
          <div class="h-full rounded-full transition-all" :class="tone.bar" :style="{ width: width(budget.ratio) }" />
          <span class="absolute -top-0.5 h-3.5 w-0.5 rounded bg-amber-500" :style="{ insetInlineStart: `${budget.alert}%` }" :title="t('budget.alertAt', { n: budget.alert })" />
        </div>
        <p class="muted mt-2 text-xs">
          {{ t('budget.alertAt', { n: budget.alert }) }} · {{ t(budget.stop ? 'budget.stopsAt' : 'budget.warnsAt') }} · {{ t('budget.resets', { date: formatDay(budget.resetsAt) }) }}
        </p>
      </template>
      <p v-else class="muted mt-1 max-w-2xl text-sm">{{ t('budget.none') }}</p>
      <LicenseNotice feature="budget" class="mt-3" />

      <p v-if="budget.simulation" class="muted mt-2 text-xs">{{ t('budget.simulation') }}</p>
      <p v-else-if="budget.forecast && budget.state !== 'reached'" class="mt-2 text-xs" :class="budget.limit !== null && budget.forecast > budget.limit ? 'text-amber-600 dark:text-amber-400' : 'muted'">{{ t(budget.limit !== null && budget.forecast > budget.limit ? 'budget.forecastOver' : 'budget.forecast', { amount: formatCost(budget.forecast) }) }}</p>

      <p v-if="budget.unpriced.length" class="mt-3 flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-xs">
        <TriangleAlert class="mt-px size-4 shrink-0 text-amber-600" />
        <span>{{ t('budget.unpriced', { models: modelNames }) }} <NuxtLink v-if="can('admin')" to="/settings?tab=models" class="font-medium underline">{{ t('budget.addPrices') }}</NuxtLink></span>
      </p>

      <div v-if="budget.paused.length" class="mt-4">
        <p class="text-xs font-medium">{{ t('budget.paused', { n: budget.paused.length }, budget.paused.length) }}</p>
        <div v-for="mission in budget.paused" :key="mission.id" class="mt-2 flex flex-wrap items-center gap-2 rounded-lg p-2.5 text-sm" style="background: var(--surface-2)">
          <NuxtLink :to="mission.conversationId ? `/chat?c=${mission.conversationId}` : '/activity'" class="min-w-0 flex-1 truncate hover:underline"><bdi>{{ mission.title }}</bdi></NuxtLink>
          <button v-if="can('contributor')" class="btn !py-1 text-xs" :disabled="busy || budget.blocked || uncovered" :title="budget.blocked ? t('budget.raiseFirst') : ''" @click="resume(mission)"><Play class="size-3.5 rtl:rotate-180" /> {{ t('components.mission.resume') }}</button>
        </div>
      </div>
    </section>

    <!-- Un business par client : où en est chacun ce mois-ci -->
    <section v-if="overview?.items.length > 1" class="card">
      <div class="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3">
        <h2 class="text-sm font-semibold">{{ t('budget.all') }}</h2>
        <span class="muted text-xs">{{ t('budget.total', { spent: formatCost(overview.spent) }) }}</span>
      </div>
      <button v-for="item in overview.items" :key="item.id" class="row-sep grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-5 py-2.5 text-start text-sm hover:bg-[var(--surface-2)] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11rem]" @click="select(item.id)">
        <span class="truncate" :class="item.id === currentId ? 'font-semibold' : ''"><bdi>{{ item.name }}</bdi></span>
        <span class="col-span-2 row-start-2 h-1.5 overflow-hidden rounded-full sm:col-span-1 sm:row-start-auto" style="background: var(--surface-2)">
          <span class="block h-full rounded-full" :class="BUDGET_TONES[item.state]!.bar" :style="{ width: item.limit ? width(item.ratio) : '0%' }" />
        </span>
        <span class="text-end text-xs whitespace-nowrap" :class="BUDGET_TONES[item.state]!.text">{{ formatCost(item.spent) }} <span class="muted">{{ item.limit ? t('dashboard.budgetOf', { limit: formatCost(item.limit) }) : t('budget.noLimit') }}</span></span>
      </button>
    </section>

    <Modal :open="Boolean(editing)" size="sm" :title="t('budget.modalTitle')" @close="editing = null">
      <div v-if="editing" class="space-y-4">
        <div>
          <label class="label" for="budget-limit">{{ t('budget.fields.limit') }}</label>
          <div class="flex items-center gap-2" dir="ltr"><span class="muted text-sm">$</span><input id="budget-limit" v-model="editing.limit" class="input" inputmode="decimal" placeholder="20"></div>
          <p class="muted mt-1 text-xs">{{ t('budget.fields.limitHint') }}</p>
        </div>
        <div>
          <label class="label" for="budget-alert">{{ t('budget.fields.alert', { n: editing.alert }) }}</label>
          <input id="budget-alert" v-model.number="editing.alert" type="range" min="50" max="95" step="5" class="w-full accent-[var(--color-brand-500)]">
        </div>
        <fieldset class="space-y-2">
          <legend class="label">{{ t('budget.fields.atLimit') }}</legend>
          <label class="flex items-start gap-2 text-sm"><input v-model="editing.stop" type="radio" :value="true" class="mt-1"> <span>{{ t('budget.fields.stop') }} <span class="muted block text-xs">{{ t('budget.fields.stopHint') }}</span></span></label>
          <label class="flex items-start gap-2 text-sm"><input v-model="editing.stop" type="radio" :value="false" class="mt-1"> <span>{{ t('budget.fields.warn') }} <span class="muted block text-xs">{{ t('budget.fields.warnHint') }}</span></span></label>
        </fieldset>
      </div>
      <template #footer>
        <button v-if="can('manager')" class="btn" @click="editing = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="save">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
</template>
