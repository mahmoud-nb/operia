<script setup lang="ts">
import { Star } from 'lucide-vue-next'

const props = defineProps<{ modelValue?: number | null, readonly?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
const hover = ref(0)
const shown = computed(() => hover.value || Math.round(props.modelValue ?? 0))
</script>

<template>
  <span class="inline-flex items-center" @mouseleave="hover = 0">
    <button
      v-for="n in 5"
      :key="n"
      type="button"
      :disabled="readonly"
      class="p-0.5 disabled:cursor-default"
      :aria-label="$t('components.stars', { n })"
      @mouseenter="!readonly && (hover = n)"
      @click="emit('update:modelValue', n)"
    >
      <Star class="size-4" :class="n <= shown ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'" />
    </button>
  </span>
</template>
