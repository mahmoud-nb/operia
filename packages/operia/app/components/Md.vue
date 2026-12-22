<script setup lang="ts">
const props = defineProps<{ source?: string }>()
const html = computed(() => renderMarkdown(props.source ?? ''))

/** Liens internes (« /pipeline ») : navigation dans l'application, sans la recharger. */
function onClick(event: MouseEvent) {
  const link = (event.target as HTMLElement).closest?.('a')
  const href = link?.getAttribute('href') ?? ''
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
  if (href.startsWith('/') && !href.startsWith('//')) {
    event.preventDefault()
    navigateTo(href)
  }
  else if (/^https?:/.test(href)) {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  }
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html : HTML assaini par DOMPurify -->
  <div class="prose-op" @click="onClick" v-html="html" />
</template>
