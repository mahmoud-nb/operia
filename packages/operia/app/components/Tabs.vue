<script setup lang="ts">
defineProps<{ modelValue: string, tabs: { id: string, label: string, count?: number }[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <div class="mb-5 flex flex-wrap gap-1 border-b" style="border-color: var(--border)">
    <button
      v-for="tab in tabs"
      :key="tab.id"
      class="-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition"
      :class="modelValue === tab.id ? 'border-brand-500 text-brand-600 dark:text-brand-300' : 'muted border-transparent hover:text-[var(--text)]'"
      @click="emit('update:modelValue', tab.id)"
    >
      {{ tab.label }}
      <span v-if="tab.count" class="badge">{{ tab.count }}</span>
    </button>
  </div>
</template>
