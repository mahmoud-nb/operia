<script setup lang="ts">
const props = defineProps<{ modelValue: string, tabs: { id: string, label: string, count?: number }[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const list = ref<HTMLElement | null>(null)

/** Flèches, Début et Fin : passage d'un onglet à l'autre (inversé en arabe). */
function onKey(event: KeyboardEvent) {
  const index = props.tabs.findIndex(tab => tab.id === props.modelValue)
  const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
  const back = document.documentElement.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft'
  const last = props.tabs.length - 1
  const next = event.key === forward ? (index >= last ? 0 : index + 1) : event.key === back ? (index <= 0 ? last : index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (next < 0) return
  event.preventDefault()
  emit('update:modelValue', props.tabs[next]!.id)
  nextTick(() => list.value?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus())
}
</script>

<template>
  <!-- Sur petit écran, les onglets défilent au lieu de passer à la ligne. -->
  <div ref="list" class="no-scrollbar mb-5 flex gap-1 overflow-x-auto border-b" style="border-color: var(--border)" role="tablist" @keydown="onKey">
    <button
      v-for="tab in tabs"
      :key="tab.id"
      role="tab"
      :aria-selected="modelValue === tab.id"
      :tabindex="modelValue === tab.id ? 0 : -1"
      class="flex min-h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition"
      :class="modelValue === tab.id ? 'border-brand-500 text-brand-600 dark:text-brand-300' : 'muted border-transparent hover:text-[var(--text)]'"
      @click="emit('update:modelValue', tab.id)"
    >
      {{ tab.label }}
      <span v-if="tab.count" class="badge">{{ tab.count }}</span>
    </button>
  </div>
</template>
