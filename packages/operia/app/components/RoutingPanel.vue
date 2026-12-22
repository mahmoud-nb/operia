<script setup lang="ts">
import { ArrowRight, BarChart3, Cloud, Crown, Laptop, Lightbulb, PiggyBank, Pin, Rocket, Scale, ShieldCheck, TrendingUp } from 'lucide-vue-next'

// Choix des modèles : stratégie, ce qu'Operia retient pour chaque niveau (et
// pourquoi), repli automatique, escalade des étapes faibles, conseils contextuels.
const emit = defineEmits<{ openProvider: [id: string], openTab: [id: string] }>()
const { api, toast } = useApp()
const { t } = useI18n()

const plan = ref<any>(null)
const busy = ref(false)

const STRATEGIES = [
  { id: 'quality', icon: Crown },
  { id: 'balanced', icon: Scale, recommended: true },
  { id: 'economy', icon: PiggyBank },
] as const

async function load() {
  plan.value = await api('/routing/plan')
}

async function update(patch: Record<string, unknown>) {
  busy.value = true
  try {
    plan.value = await api('/routing/policy', { method: 'PUT', body: patch })
    toast(t('routingPanel.saved'), 'success')
  }
  finally {
    busy.value = false
  }
}

async function pin(tier: string, ref: string) {
  const pins = Object.fromEntries((plan.value?.tiers ?? []).map((row: any) => [row.tier, row.pinned]))
  await api('/routing', { method: 'PUT', body: { ...pins, [tier]: ref } })
  await load()
  toast(ref ? t('routingPanel.pinned') : t('routingPanel.unpinned'), 'success')
}

function cost(model: any): string {
  if (!model) return ''
  if (model.free) return t('routingPanel.free')
  if (model.typicalCost == null) return t('routingPanel.unknownPrice')
  return t('routingPanel.perRun', { cost: formatUnitPrice(model.typicalCost) })
}

// Résultats réels d'un modèle : écart à votre moyenne, nombre de résultats comparables.
const RESULT_TONES: Record<string, string> = {
  better: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  worse: 'bg-red-500/10 text-red-600 dark:text-red-400',
  neutral: 'bg-[var(--surface-2)] muted',
  learning: 'bg-[var(--surface-2)] muted',
}
const resultLabel = (results: any) => resultsText(t, results)

const chain = (alternatives: any[]) => alternatives.map(a => `${a.label} (${a.providerName})`).join(' → ')
const tierList = (tiers: string[]) => tiers.map(tier => tierLabel(tier)).join(', ')
const hasHint = (id: string) => plan.value?.hints.some((h: any) => h.id === id)
const advice = computed(() => (plan.value?.hints ?? []).filter((h: any) => h.id !== 'noProvider'))

const HINT_ACTIONS: Record<string, { label: string, run: () => void }> = {
  missingPrices: { label: 'compare', run: () => emit('openTab', 'compare') },
  rateToRefine: { label: 'activity', run: () => navigateTo('/activity?tab=runs') },
  economyQuality: { label: 'compare', run: () => emit('openTab', 'compare') },
}

defineExpose({ load })
onMounted(load)
</script>

<template>
  <section v-if="plan" class="card p-5">
    <h2 class="text-base font-semibold">{{ t('routingPanel.title') }}</h2>
    <p class="muted mt-1 max-w-3xl text-sm">{{ t('routingPanel.subtitle') }}</p>

    <!-- Aucun modèle : trois façons de démarrer -->
    <div v-if="hasHint('noProvider')" class="mt-4 rounded-xl border border-brand-500/30 bg-brand-500/5 p-4">
      <p class="flex items-center gap-2 text-sm font-semibold"><Rocket class="size-4 text-brand-600" /> {{ t('routingPanel.start.title') }}</p>
      <p class="muted mt-1 text-sm">{{ t('routingPanel.start.text') }}</p>
      <div class="mt-3 grid gap-3 md:grid-cols-3">
        <div class="rounded-lg p-3" style="background: var(--surface)">
          <p class="flex items-center gap-2 text-sm font-semibold"><Laptop class="size-4" /> {{ t('routingPanel.start.local.title') }}</p>
          <p class="muted mt-1 text-xs">{{ t('routingPanel.start.local.text') }}</p>
          <button class="btn mt-3 !py-1 text-xs" type="button" @click="emit('openProvider', 'ollama')">{{ t('routingPanel.start.local.action') }} <ArrowRight class="size-3.5 rtl:rotate-180" /></button>
        </div>
        <div class="rounded-lg p-3" style="background: var(--surface)">
          <p class="flex items-center gap-2 text-sm font-semibold"><Cloud class="size-4" /> {{ t('routingPanel.start.online.title') }}</p>
          <p class="muted mt-1 text-xs">{{ t('routingPanel.start.online.text') }}</p>
          <button class="btn mt-3 !py-1 text-xs" type="button" @click="emit('openProvider', 'google')">{{ t('routingPanel.start.online.action') }} <ArrowRight class="size-3.5 rtl:rotate-180" /></button>
        </div>
        <div class="rounded-lg p-3" style="background: var(--surface)">
          <p class="flex items-center gap-2 text-sm font-semibold"><Rocket class="size-4" /> {{ t('routingPanel.start.paid.title') }}</p>
          <p class="muted mt-1 text-xs">{{ t('routingPanel.start.paid.text') }}</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button class="btn !py-1 text-xs" type="button" @click="emit('openProvider', 'deepseek')">{{ t('routingPanel.start.paid.deepseek') }}</button>
            <button class="btn !py-1 text-xs" type="button" @click="emit('openProvider', 'anthropic')">{{ t('routingPanel.start.paid.claude') }}</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Stratégie -->
    <div class="mt-5 grid gap-3 md:grid-cols-3" role="radiogroup" :aria-label="t('routingPanel.strategyLabel')">
      <button
        v-for="item in STRATEGIES"
        :key="item.id"
        type="button"
        role="radio"
        :aria-checked="plan.policy.strategy === item.id"
        :disabled="busy"
        class="relative flex flex-col gap-1 rounded-xl border p-4 text-start transition"
        :class="plan.policy.strategy === item.id ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'"
        @click="plan.policy.strategy !== item.id && update({ strategy: item.id })"
      >
        <span class="flex items-center gap-2 text-sm font-semibold">
          <component :is="item.icon" class="size-4" :class="plan.policy.strategy === item.id ? 'text-brand-600' : 'muted'" />
          {{ t(`routingPanel.strategies.${item.id}.title`) }}
          <span v-if="'recommended' in item" class="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">{{ t('routingPanel.recommended') }}</span>
        </span>
        <span class="text-xs">{{ t(`routingPanel.strategies.${item.id}.text`) }}</span>
        <span class="muted text-[11px]">{{ t(`routingPanel.strategies.${item.id}.ideal`) }}</span>
      </button>
    </div>

    <!-- Ce qu'Operia utilise -->
    <div class="mt-6">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-sm font-semibold">{{ t('routingPanel.inUse') }}</h3>
        <p class="muted text-[11px]">{{ t('routingPanel.profile', { input: formatTokens(plan.profile.input), output: formatTokens(plan.profile.output) }) }}</p>
      </div>
      <div class="mt-2 divide-y rounded-xl border" style="border-color: var(--border)">
        <div v-for="row in plan.tiers" :key="row.tier" class="grid gap-3 p-4 lg:grid-cols-[10rem_minmax(0,1fr)_14rem]" style="border-color: var(--border)">
          <div>
            <p class="text-sm font-semibold">{{ tierLabel(row.tier) }}</p>
            <p class="muted text-[11px]">{{ t(`tiers.${row.tier}.use`) }}</p>
          </div>
          <div class="min-w-0">
            <template v-if="row.chosen">
              <p class="flex flex-wrap items-center gap-2 text-sm">
                <span class="font-medium" dir="ltr">{{ row.chosen.label }}</span>
                <span v-if="row.chosen.source !== 'simulation'" class="muted text-xs">{{ row.chosen.providerName }}</span>
                <span class="rounded-full px-2 py-0.5 text-[10px] font-medium" :class="row.chosen.source === 'manual' || row.chosen.source === 'agent' ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300' : 'bg-[var(--surface-2)] muted'">
                  <Pin v-if="row.chosen.source === 'manual'" class="inline size-3" /> {{ t(`routingPanel.source.${row.chosen.source}`) }}
                </span>
                <span v-if="row.chosen.source !== 'simulation'" class="rounded-full px-2 py-0.5 text-[10px] font-medium" :class="row.chosen.proven ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'">
                  {{ row.chosen.proven ? t('routingPanel.proven', { score: formatNumber(row.chosen.quality) }) : t('routingPanel.trial') }}
                </span>
                <span v-if="row.chosen.results && plan.policy.useResults" class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium" :class="RESULT_TONES[row.chosen.results.verdict]">
                  <BarChart3 class="size-3" /> {{ resultLabel(row.chosen.results) }}
                </span>
              </p>
              <p v-if="row.chosen.source !== 'simulation'" class="mt-0.5 text-xs font-medium tabular-nums">{{ cost(row.chosen) }}</p>
              <p class="muted mt-0.5 text-xs">{{ row.chosen.reason }}</p>
              <p v-if="plan.policy.fallback && row.chosen.source !== 'simulation'" class="muted mt-1 flex items-start gap-1 text-[11px]">
                <ShieldCheck class="mt-px size-3 shrink-0" />
                <span v-if="row.alternatives.length" dir="auto">{{ t('routingPanel.fallbackChain', { chain: chain(row.alternatives) }) }}</span>
                <span v-else>{{ t('routingPanel.noFallback') }}</span>
              </p>
            </template>
            <p v-else class="muted text-sm">—</p>
          </div>
          <div v-if="row.options.length">
            <label class="label !text-[11px]" :for="`pin-${row.tier}`">{{ t('routingPanel.pinLabel', { tier: tierLabel(row.tier) }) }}</label>
            <select :id="`pin-${row.tier}`" class="input !py-1.5 text-xs" :value="row.pinned" :disabled="busy" @change="pin(row.tier, ($event.target as HTMLSelectElement).value)">
              <option value="">{{ t('routingPanel.automatic') }}</option>
              <option v-for="option in row.options" :key="option.ref" :value="option.ref">
                {{ option.label }} — {{ option.providerName }}{{ option.typicalCost != null ? ` · ${formatUnitPrice(option.typicalCost)}` : '' }}{{ option.tier !== row.tier ? ` · ${tierLabel(option.tier)}` : '' }}
              </option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <!-- Sécurité et qualité -->
    <div class="mt-6">
      <h3 class="text-sm font-semibold">{{ t('routingPanel.options') }}</h3>
      <div class="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div class="flex items-start gap-3 rounded-xl border p-4" style="border-color: var(--border)">
          <ShieldCheck class="mt-0.5 size-5 shrink-0 text-emerald-600" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{{ t('routingPanel.fallback.title') }}</p>
            <p class="muted mt-0.5 text-xs">{{ t('routingPanel.fallback.text') }}</p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="plan.policy.fallback"
            :aria-label="t('routingPanel.fallback.title')"
            :disabled="busy"
            class="relative h-6 w-11 shrink-0 rounded-full transition"
            :class="plan.policy.fallback ? 'bg-brand-600' : 'bg-[var(--border)]'"
            @click="update({ fallback: !plan.policy.fallback })"
          >
            <span class="absolute top-0.5 size-5 rounded-full bg-white shadow transition-all" :class="plan.policy.fallback ? 'start-[1.375rem]' : 'start-0.5'" />
          </button>
        </div>
        <div class="flex items-start gap-3 rounded-xl border p-4" style="border-color: var(--border)">
          <TrendingUp class="mt-0.5 size-5 shrink-0 text-violet-600" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{{ t('routingPanel.escalation.title') }}</p>
            <p class="muted mt-0.5 text-xs">{{ t('routingPanel.escalation.text', { below: plan.policy.escalateBelow }) }}</p>
            <div v-if="plan.policy.escalation" class="mt-2 flex items-center gap-2">
              <label class="muted text-xs" for="escalate-below">{{ t('routingPanel.escalation.threshold') }}</label>
              <select id="escalate-below" class="input !w-auto !py-1 text-xs" :value="plan.policy.escalateBelow" :disabled="busy" @change="update({ escalateBelow: Number(($event.target as HTMLSelectElement).value) })">
                <option v-for="n in [1, 2, 3]" :key="n" :value="n">{{ t('routingPanel.escalation.thresholdOption', { n }) }}</option>
              </select>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="plan.policy.escalation"
            :aria-label="t('routingPanel.escalation.title')"
            :disabled="busy"
            class="relative h-6 w-11 shrink-0 rounded-full transition"
            :class="plan.policy.escalation ? 'bg-brand-600' : 'bg-[var(--border)]'"
            @click="update({ escalation: !plan.policy.escalation })"
          >
            <span class="absolute top-0.5 size-5 rounded-full bg-white shadow transition-all" :class="plan.policy.escalation ? 'start-[1.375rem]' : 'start-0.5'" />
          </button>
        </div>
        <div class="flex items-start gap-3 rounded-xl border p-4" style="border-color: var(--border)">
          <BarChart3 class="mt-0.5 size-5 shrink-0 text-brand-600" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{{ t('routingPanel.useResults.title') }}</p>
            <p class="muted mt-0.5 text-xs">{{ t('routingPanel.useResults.text') }}</p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="plan.policy.useResults"
            :aria-label="t('routingPanel.useResults.title')"
            :disabled="busy"
            class="relative h-6 w-11 shrink-0 rounded-full transition"
            :class="plan.policy.useResults ? 'bg-brand-600' : 'bg-[var(--border)]'"
            @click="update({ useResults: !plan.policy.useResults })"
          >
            <span class="absolute top-0.5 size-5 rounded-full bg-white shadow transition-all" :class="plan.policy.useResults ? 'start-[1.375rem]' : 'start-0.5'" />
          </button>
        </div>
      </div>
    </div>

    <!-- Conseils -->
    <div v-if="advice.length" class="mt-6 space-y-2">
      <h3 class="text-sm font-semibold">{{ t('routingPanel.advice') }}</h3>
      <div v-for="hint in advice" :key="hint.id" class="flex items-start gap-3 rounded-lg bg-amber-500/5 px-3 py-2.5 text-sm">
        <Lightbulb class="mt-0.5 size-4 shrink-0 text-amber-500" />
        <p class="min-w-0 flex-1">
          {{ t(`routingPanel.hints.${hint.id}`, { ...(hint.params ?? {}), tiers: hint.params?.tiers ? tierList(hint.params.tiers) : '' }) }}
          <button v-if="HINT_ACTIONS[hint.id]" type="button" class="ms-1 font-medium text-brand-600 underline" @click="HINT_ACTIONS[hint.id]!.run()">{{ t(`routingPanel.hintActions.${HINT_ACTIONS[hint.id]!.label}`) }}</button>
        </p>
      </div>
    </div>
  </section>
</template>
