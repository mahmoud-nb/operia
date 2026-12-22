<script setup lang="ts">
import { TrendingUp } from 'lucide-vue-next'

// Activité semaine par semaine : une mesure à la fois, sur un seul axe. Les chiffres
// viennent des faits enregistrés (prospects, emails, publications, résultats).
const props = defineProps<{ trends: { weeks: { from: string, to: string }[], series: { id: string, values: number[] }[] } }>()
const { t } = useI18n()

const picked = ref('')
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0)
// Par défaut : la mesure la plus fournie, pour ne pas ouvrir sur un graphique vide.
const active = computed(() => props.trends.series.find(s => s.id === picked.value)
  ?? props.trends.series.find(s => s.id === 'prospects_found' && total(s.values)) ?? props.trends.series.find(s => total(s.values)) ?? props.trends.series[0]!)
const empty = computed(() => props.trends.series.every(s => !total(s.values)))

/** Échelle « ronde » : 1, 2 ou 5 × une puissance de dix. */
const top = computed(() => {
  const max = Math.max(...active.value.values, 1)
  const power = 10 ** Math.floor(Math.log10(max))
  const unit = [1, 2, 4, 5, 10].find(step => step * power >= max)! * power
  return Math.max(2, unit)
})
const ticks = computed(() => [top.value, top.value / 2, 0])
const hovered = ref<number | null>(null)
const span = (week: { from: string, to: string }) => t('trends.span', { from: formatDay(week.from), to: formatDay(week.to) })
const compact = (value: number) => (value >= 1000 ? `${formatNumber(value / 1000, 1)} k` : formatNumber(value, 0))
</script>

<template>
  <section class="card flex flex-col">
    <div class="px-4 pt-3">
      <h2 class="flex items-center gap-1.5 text-sm font-semibold"><TrendingUp class="size-4 text-brand-500" /> {{ t('trends.title') }}</h2>
      <p class="muted text-xs">{{ t('trends.subtitle') }}</p>
    </div>
    <p v-if="empty" class="muted px-4 py-8 text-center text-sm">{{ t('trends.empty') }}</p>
    <template v-else>
      <div class="no-scrollbar mt-3 flex gap-1 overflow-x-auto px-4" role="group" :aria-label="t('trends.title')">
        <button
          v-for="series in trends.series"
          :key="series.id"
          class="min-h-10 shrink-0 rounded-lg px-3 py-1 text-start transition"
          :class="series.id === active.id ? 'bg-brand-500/10' : 'hover:bg-[var(--surface-2)]'"
          :aria-pressed="series.id === active.id"
          @click="picked = series.id"
        >
          <span class="block text-lg leading-6 font-semibold">{{ compact(total(series.values)) }}</span>
          <span class="block text-[11px]" :class="series.id === active.id ? 'text-[var(--text)]' : 'muted'">{{ t(`trends.series.${series.id}`) }}</span>
        </button>
      </div>

      <div class="flex-1 px-4 pt-6 pb-3">
        <div class="relative ms-8 h-40" @pointerleave="hovered = null">
          <div v-for="tick in ticks" :key="tick" class="absolute inset-x-0 border-t" :style="{ bottom: `${(tick / top) * 100}%`, borderColor: 'var(--border)' }">
            <span class="muted absolute end-full me-2 -translate-y-1/2 text-[11px] tabular-nums">{{ compact(tick) }}</span>
          </div>
          <div class="absolute inset-0 flex">
            <button
              v-for="(value, index) in active.values"
              :key="index"
              type="button"
              class="group relative flex h-full flex-1 cursor-default items-end justify-center !rounded-none"
              :aria-label="`${span(trends.weeks[index]!)} : ${formatNumber(value, 0)}`"
              @pointerenter="hovered = index"
              @focus="hovered = index"
              @blur="hovered = null"
            >
              <span
                class="chart-bar block w-full max-w-6 rounded-t transition-[height,opacity] duration-500"
                :class="hovered !== null && hovered !== index ? 'opacity-45' : ''"
                :style="{ height: `${(value / top) * 100}%`, minHeight: value ? '3px' : '0' }"
              />
              <span
                v-if="hovered === index"
                class="pointer-events-none absolute z-10 rounded-lg border px-2.5 py-1.5 text-start text-xs whitespace-nowrap"
                :class="index > active.values.length / 2 ? 'end-0' : 'start-0'"
                :style="{ bottom: `calc(${(value / top) * 100}% + 8px)`, background: 'var(--overlay)', borderColor: 'var(--border)', boxShadow: 'var(--shadow-pop)' }"
              >
                <strong class="block text-sm">{{ formatNumber(value, 0) }}</strong>
                <span class="muted">{{ span(trends.weeks[index]!) }}</span>
              </span>
            </button>
          </div>
        </div>
        <div class="muted ms-8 mt-1.5 flex text-center text-[11px]" aria-hidden="true">
          <span v-for="(week, index) in trends.weeks" :key="week.to" class="flex min-w-0 flex-1 justify-center" :class="index % 2 ? '' : 'max-sm:invisible'"><span class="whitespace-nowrap">{{ formatDay(week.to) }}</span></span>
        </div>
      </div>

      <!-- Un tableau ignore la largeur de « sr-only » : c'est son conteneur qui le masque. -->
      <div class="sr-only"><table>
        <caption>{{ t('trends.title') }}</caption>
        <thead><tr><th>{{ t('trends.week') }}</th><th v-for="series in trends.series" :key="series.id">{{ t(`trends.series.${series.id}`) }}</th></tr></thead>
        <tbody><tr v-for="(week, index) in trends.weeks" :key="week.to"><th>{{ span(week) }}</th><td v-for="series in trends.series" :key="series.id">{{ series.values[index] }}</td></tr></tbody>
      </table></div>
    </template>
  </section>
</template>
