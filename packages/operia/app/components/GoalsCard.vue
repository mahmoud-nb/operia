<script setup lang="ts">
import { Link2, Sparkles, Target } from 'lucide-vue-next'

// Objectifs du business : progression mesurée à partir des faits (ou déclarée),
// rythme attendu d'après l'échéance, et réglage guidé de la mesure de chaque objectif.
const props = defineProps<{ goals: any[], indicators: any[], measures: string[] }>()
const emit = defineEmits<{ changed: [] }>()
const { api, toast } = useApp()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const editing = ref<any>(null)
const saving = ref(false)

const STATUS_TONES: Record<string, string> = {
  achieved: '!bg-emerald-500/10 !text-emerald-600',
  on_track: '!bg-sky-500/10 !text-sky-600',
  behind: '!bg-amber-500/15 !text-amber-700 dark:!text-amber-300',
  late: '!bg-red-500/10 !text-red-600',
  no_target: '',
  unmeasured: '',
}
const BAR_TONES: Record<string, string> = { achieved: 'bg-emerald-500', on_track: 'bg-sky-500', behind: 'bg-amber-500', late: 'bg-red-500', no_target: 'bg-slate-400', unmeasured: 'bg-slate-400' }

const RATES = ['reply_rate', 'close_rate']
const COUNTS = ['customers_won', 'prospects_found', 'prospects_qualified', 'prospects_contacted', 'meetings', 'emails_sent', 'posts_published']
const isCount = (measure: string) => COUNTS.includes(measure)

const percent = (goal: any) => {
  if (goal.progress !== null) return Math.round(goal.progress * 100)
  return goal.manualProgress ?? 0
}
const sourceLabel = (goal: any) => {
  if (goal.link.kpiId) return props.indicators.find(i => i.id === goal.link.kpiId)?.name ?? ''
  if (goal.link.measure) return t(`indicators.measures.${goal.link.measure}.label`) + (goal.link.period ? ` · ${t(`indicators.pace.${goal.link.period}`)}` : '')
  return ''
}
const valueLine = (goal: any) => {
  if (goal.status === 'unmeasured') return goal.manualProgress !== null ? t('goals.declared', { n: goal.manualProgress }) : t('goals.unmeasured')
  const current = formatMeasure(goal.current, goal.format)
  if (!goal.link.targetValue) return t('goals.noTarget', { current })
  const target = goal.format === 'rate' ? formatMeasure(goal.link.targetValue / 100, 'rate') : formatMeasure(goal.link.targetValue, goal.format === 'count' ? 'count' : 'decimal')
  return t('goals.progressLine', { current, target })
}

function open(goal: any) {
  const link = goal.link
  editing.value = {
    goal,
    source: link.kpiId ? `kpi:${link.kpiId}` : link.measure ?? '',
    pace: link.period ?? '',
    targetValue: link.targetValue ?? '',
    dueDate: link.dueDate ? String(link.dueDate).slice(0, 10) : '',
    progress: goal.manualProgress ?? 0,
  }
}

async function save() {
  const draft = editing.value
  const kpiId = draft.source.startsWith('kpi:') ? draft.source.slice(4) : null
  const measure = kpiId ? null : draft.source || null
  saving.value = true
  try {
    await api(`/goals/${draft.goal.id}/link`, {
      method: 'PUT',
      body: {
        measure,
        kpiId,
        period: measure && isCount(measure) ? draft.pace || null : null,
        targetValue: draft.source ? draft.targetValue : null,
        dueDate: draft.dueDate || null,
        ...(draft.source ? {} : { progress: draft.progress }),
      },
    })
    editing.value = null
    toast(t('goals.saved'), 'success')
    emit('changed')
  }
  finally {
    saving.value = false
  }
}

const draftMeasure = computed(() => {
  const source = editing.value?.source ?? ''
  return source && !source.startsWith('kpi:') ? source : ''
})

// Lien depuis un conseil ou le guide (?goals=…) : ouvre l'objectif désigné, sinon le premier non mesuré.
function openRequested() {
  if (!route.query.goals) return
  const goal = props.goals.find(g => g.id === route.query.goals) ?? props.goals.find(g => g.status === 'unmeasured' && g.manualProgress === null) ?? props.goals[0]
  if (goal) open(goal)
  router.replace({ query: {} })
}
watch(() => route.query.goals, openRequested)
onMounted(openRequested)
</script>

<template>
  <section class="card">
    <div class="flex items-center justify-between gap-2 px-4 py-3">
      <h2 class="flex items-center gap-1.5 text-sm font-semibold"><Target class="size-4 text-brand-500" /> {{ t('dashboard.goals') }}</h2>
    </div>
    <p v-if="!goals.length" class="muted row-sep px-4 py-4 text-sm">{{ t('dashboard.noGoals') }}</p>
    <button v-if="can('contributor')" v-for="goal in goals" :key="goal.id" class="row-sep block w-full px-4 py-3 text-start hover:bg-[var(--surface-2)]" @click="open(goal)">
      <div class="flex items-start gap-2">
        <p class="min-w-0 flex-1 text-sm font-medium">{{ goal.name }}</p>
        <span class="badge shrink-0" :class="STATUS_TONES[goal.status]">{{ t(`goals.status.${goal.status}`) }}</span>
      </div>
      <div class="relative mt-2 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
        <div class="h-full rounded-full transition-all" :class="BAR_TONES[goal.status]" :style="{ width: `${percent(goal)}%` }" />
        <!-- Repère du rythme attendu à date -->
        <div v-if="goal.expected !== null && goal.status !== 'achieved' && goal.link.measure && !goal.link.period" class="absolute inset-y-0 w-0.5 bg-[var(--text)] opacity-40" :style="{ insetInlineStart: `${Math.round(goal.expected * 100)}%` }" :title="t('goals.expectedMark', { n: Math.round(goal.expected * 100) })" />
      </div>
      <p class="muted mt-1.5 text-xs">
        {{ valueLine(goal) }}<template v-if="sourceLabel(goal)"> · {{ sourceLabel(goal) }}</template><template v-if="goal.link.dueDate"> · {{ t('goals.due', { date: formatDay(goal.link.dueDate) }) }}</template>
      </p>
      <p v-if="goal.link.suggested" class="mt-1 flex items-center gap-1 text-[11px] text-brand-600 dark:text-brand-300"><Sparkles class="size-3" /> {{ t('goals.suggested') }}</p>
      <p v-else-if="goal.status === 'unmeasured' && goal.manualProgress === null" class="mt-1 flex items-center gap-1 text-[11px] text-brand-600 dark:text-brand-300"><Link2 class="size-3" /> {{ t('goals.linkIt') }}</p>
    </button>

    <Modal :open="Boolean(editing)" size="md" :title="editing?.goal.name ?? ''" @close="editing = null">
      <div v-if="editing" class="space-y-3">
        <p v-if="editing.goal.metric || editing.goal.target || editing.goal.deadline" class="muted text-xs">
          {{ t('goals.statedAs', { text: [editing.goal.metric, editing.goal.target, editing.goal.deadline].filter(Boolean).join(' · ') }) }}
        </p>
        <div>
          <label class="label" for="goal-source">{{ t('goals.measuredBy') }}</label>
          <select id="goal-source" v-model="editing.source" class="input">
            <optgroup :label="t('goals.auto')">
              <option v-for="measure in measures" :key="measure" :value="measure">{{ t(`indicators.measures.${measure}.label`) }}</option>
            </optgroup>
            <optgroup v-if="indicators.length" :label="t('goals.fromIndicator')">
              <option v-for="indicator in indicators" :key="indicator.id" :value="`kpi:${indicator.id}`">{{ indicator.name }}</option>
            </optgroup>
            <option value="">{{ t('goals.notMeasurable') }}</option>
          </select>
          <p v-if="draftMeasure" class="muted mt-1 text-xs">{{ t(`indicators.measures.${draftMeasure}.hint`) }}</p>
        </div>

        <div v-if="draftMeasure && isCount(draftMeasure)">
          <label class="label" for="goal-pace">{{ t('goals.counting') }}</label>
          <select id="goal-pace" v-model="editing.pace" class="input">
            <option value="">{{ t('goals.cumulative') }}</option>
            <option value="week">{{ t('goals.paceOption', { pace: t('indicators.pace.week') }) }}</option>
            <option value="month">{{ t('goals.paceOption', { pace: t('indicators.pace.month') }) }}</option>
          </select>
        </div>

        <div v-if="editing.source" class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="goal-target">{{ RATES.includes(draftMeasure) ? t('goals.targetPercent') : t('goals.target') }}</label>
            <input id="goal-target" v-model="editing.targetValue" type="number" min="0" step="any" class="input">
          </div>
          <div>
            <label class="label" for="goal-due">{{ t('goals.dueDate') }}</label>
            <input id="goal-due" v-model="editing.dueDate" type="date" class="input">
          </div>
        </div>

        <div v-else>
          <label class="label" for="goal-progress">{{ t('goals.manualProgress', { n: editing.progress }) }}</label>
          <input id="goal-progress" v-model.number="editing.progress" type="range" min="0" max="100" step="5" class="w-full accent-[var(--color-brand-500,#6366f1)]">
          <label class="label mt-3" for="goal-due-manual">{{ t('goals.dueDate') }}</label>
          <input id="goal-due-manual" v-model="editing.dueDate" type="date" class="input">
        </div>
        <p class="muted text-xs">{{ t('goals.help') }}</p>
      </div>
      <template #footer>
        <button class="btn" @click="editing = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="saving" @click="save">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </section>
</template>
