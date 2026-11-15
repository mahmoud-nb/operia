<script setup lang="ts">
defineProps<{ title: string, text?: string }>()
</script>

<template>
  <div class="rounded-xl border border-dashed px-6 py-10 text-center" style="border-color: var(--border)">
    <p class="text-sm font-medium">{{ title }}</p>
    <p v-if="text" class="muted mx-auto mt-1 max-w-md text-sm">{{ text }}</p>
    <div v-if="$slots.default" class="mt-4 flex justify-center gap-2">
      <slot />
    </div>
  </div>
</template>
