<script setup lang="ts">
import { Filter } from 'lucide-vue-next'

// Entonnoir commercial : combien de prospects ont franchi chaque étape, et la part
// qui passe de l'une à l'autre. Une seule teinte : la longueur porte l'information.
const props = defineProps<{ funnel: { total: number, contacted: number, discussion: number, customer: number } }>()
const { t } = useI18n()
const steps = computed(() => {
  const values = [['new', props.funnel.total], ['contacted', props.funnel.contacted], ['discussion', props.funnel.discussion], ['customer', props.funnel.customer]] as const
  return values.map(([id, value], index) => {
    const before = index ? values[index - 1]![1] : 0
    return { id, value, width: props.funnel.total ? (value / props.funnel.total) * 100 : 0, rate: index && before ? Math.round((value / before) * 100) : null }
  })
})
</script>

<template>
  <section class="card flex flex-col">
    <div class="flex items-start justify-between gap-2 px-4 pt-3">
      <div>
        <h2 class="flex items-center gap-1.5 text-sm font-semibold"><Filter class="size-4 text-brand-500" /> {{ t('funnel.title') }}</h2>
        <p class="muted text-xs">{{ t('funnel.subtitle') }}</p>
      </div>
      <NuxtLink to="/pipeline" class="hit muted shrink-0 text-xs hover:underline">{{ t('funnel.open') }}</NuxtLink>
    </div>
    <div v-if="!funnel.total" class="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
      <p class="muted text-sm">{{ t('funnel.empty') }}</p>
      <NuxtLink to="/pipeline" class="btn">{{ t('funnel.start') }}</NuxtLink>
    </div>
    <ol v-else class="flex flex-1 flex-col justify-center gap-4 px-4 py-4">
      <li v-for="step in steps" :key="step.id">
        <div class="flex items-baseline justify-between gap-2 text-sm">
          <span>{{ t(`pipeline.stages.${step.id}`) }}</span>
          <span class="flex items-baseline gap-2">
            <span v-if="step.rate !== null" class="muted text-xs">{{ t('funnel.rate', { n: step.rate }) }}</span>
            <strong class="min-w-6 text-end tabular-nums">{{ step.value }}</strong>
          </span>
        </div>
        <div class="mt-1.5 h-2.5 overflow-hidden rounded-e" style="background: var(--surface-2)">
          <div class="chart-bar h-full rounded-e transition-[width] duration-500" :style="{ width: `${step.width}%`, minWidth: step.value ? '4px' : '0' }" />
        </div>
      </li>
    </ol>
  </section>
</template>
