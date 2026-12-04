<script setup lang="ts">
import { X } from 'lucide-vue-next'

const props = withDefaults(defineProps<{ open: boolean, title?: string, size?: 'md' | 'lg' | 'xl' }>(), { size: 'lg' })
const emit = defineEmits<{ close: [] }>()

const width = computed(() => ({ md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' })[props.size])

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="lm-fade fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[2px] sm:p-8" @mousedown.self="emit('close')">
      <div class="card lm-pop w-full" :class="width" style="box-shadow: var(--shadow-pop)" role="dialog" aria-modal="true" :aria-label="title">
        <div class="flex items-center justify-between gap-4 border-b px-5 py-3" style="border-color: var(--border)">
          <h2 class="truncate text-base font-semibold">
            <slot name="title">{{ title }}</slot>
          </h2>
          <button class="btn btn-ghost !p-1.5" :aria-label="$t('actions.close')" @click="emit('close')">
            <X class="size-4" />
          </button>
        </div>
        <div class="max-h-[75vh] overflow-y-auto p-5">
          <slot />
        </div>
        <div v-if="$slots.footer" class="flex items-center justify-end gap-2 border-t px-5 py-3" style="border-color: var(--border)">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>
