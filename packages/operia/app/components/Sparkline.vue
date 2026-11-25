<script setup lang="ts">
// Petite courbe d'évolution (les valeurs absentes interrompent la ligne).
const props = withDefaults(defineProps<{ values: (number | null)[], width?: number, height?: number }>(), { width: 84, height: 26 })

const points = computed(() => {
  const known = props.values.filter((v): v is number => v !== null)
  if (known.length < 2) return []
  const min = Math.min(...known)
  const max = Math.max(...known)
  const span = max - min || 1
  const step = props.width / Math.max(1, props.values.length - 1)
  return props.values.map((value, index) => (value === null ? null : { x: index * step, y: props.height - 3 - ((value - min) / span) * (props.height - 6) }))
})
const path = computed(() => {
  let d = ''
  let open = false
  for (const point of points.value) {
    if (!point) { open = false; continue }
    d += `${open ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)} `
    open = true
  }
  return d.trim()
})
const last = computed(() => [...points.value].reverse().find(Boolean))
</script>

<template>
  <svg v-if="path" :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" class="overflow-visible rtl:-scale-x-100" aria-hidden="true">
    <path :d="path" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
    <circle v-if="last" :cx="last.x" :cy="last.y" r="2.5" fill="currentColor" />
  </svg>
</template>
