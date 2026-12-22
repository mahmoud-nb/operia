<script setup lang="ts">
const props = defineProps<{ status?: string, label?: string, tone?: Tone }>()

const TONES: Record<Tone, string> = {
  gray: 'bg-slate-500/10 text-slate-500 dark:text-slate-400',
  blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  green: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  red: 'bg-red-500/10 text-red-600 dark:text-red-400',
  violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
}

const text = computed(() => props.label ?? (props.status ? statusLabel(props.status) : ''))
const tone = computed(() => TONES[props.tone ?? STATUS_TONES[props.status ?? ''] ?? 'gray'])
</script>

<template>
  <span class="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium" :class="tone">
    <span v-if="status === 'running' || status === 'in_progress' || status === 'revising'" class="size-1.5 animate-pulse rounded-full bg-current" />
    {{ text }}
  </span>
</template>
