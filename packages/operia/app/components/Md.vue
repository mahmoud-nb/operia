<script setup lang="ts">
const props = defineProps<{ source?: string }>()
const html = computed(() => renderMarkdown(props.source ?? ''))
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html : HTML assaini par DOMPurify -->
  <div class="prose-op" v-html="html" />
</template>
