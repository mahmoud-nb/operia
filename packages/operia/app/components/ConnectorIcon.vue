<script setup lang="ts">
import { FolderOpen, Github, Globe, Send } from 'lucide-vue-next'

// Repère visuel d'un connecteur. Dessins simplifiés aux couleurs de chaque service, faits pour
// Operia : ce ne sont pas les logos officiels. Un connecteur ajouté par l'utilisateur porte son initiale.
const props = withDefaults(defineProps<{ slug: string, name: string, size?: 'sm' | 'md' }>(), { size: 'md' })

const GENERIC: Record<string, any> = { 'web-fetch': Globe, 'local-files': FolderOpen, 'manual-publishing': Send, 'github': Github }

/** Contenu d'un dessin de 24 × 24 ; currentColor suit le thème clair ou sombre. */
const DRAWINGS: Record<string, string> = {
  'tavily': '<g fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path stroke="#3B82F6" d="M12 12V4M9 6.6 12 3.6l3 3"/><path stroke="#EAB308" d="M12 12h8M17.4 9l3 3-3 3"/><path stroke="#EF4444" d="m12 12-6.5 6.5M5 14.6v4.2h4.2"/></g>',
  'brave-search': '<path fill="#FB542B" d="m12 2.3 3 1.3h2.7L20 6.4l-.6 2 .4 1.7-2.4 7.5-5.4 4-5.4-4-2.4-7.5.4-1.7-.6-2 2.3-2.8H9z"/><path fill="#fff" d="m7.8 9 4.2 1.4L16.2 9l-1.5 4.2L12 16.8l-2.7-3.6z"/>',
  'linkedin': '<rect x="2" y="2" width="20" height="20" rx="4" fill="#0A66C2"/><g fill="#fff"><circle cx="7.4" cy="7.2" r="1.5"/><path d="M6.2 9.8h2.4v7.8H6.2zM10.5 9.8h2.3v1.1c.5-.8 1.4-1.3 2.6-1.3 2.1 0 3 1.4 3 3.7v4.3H16v-4c0-1.2-.5-1.9-1.4-1.9-1 0-1.7.7-1.7 2v3.9h-2.4z"/></g>',
  'reddit': '<circle cx="12" cy="12" r="10" fill="#FF4500"/><path d="M12 9.4 13 6l3 .7" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/><g fill="#fff"><circle cx="16.4" cy="6.8" r="1.2"/><circle cx="6.2" cy="11.8" r="1.6"/><circle cx="17.8" cy="11.8" r="1.6"/><ellipse cx="12" cy="13.4" rx="6" ry="4.2"/></g><g fill="#FF4500"><circle cx="9.6" cy="12.7" r="1.1"/><circle cx="14.4" cy="12.7" r="1.1"/></g><path d="M9.8 15.3c1.3.9 3.1.9 4.4 0" fill="none" stroke="#FF4500" stroke-width=".9" stroke-linecap="round"/>',
  'gmail': '<rect x="2.5" y="5" width="19" height="14" rx="2" fill="#fff"/><path fill="#4285F4" d="M2.5 8v9.4A1.6 1.6 0 0 0 4.1 19h2.4V8z"/><path fill="#34A853" d="M21.5 8v9.4a1.6 1.6 0 0 1-1.6 1.6h-2.4V8z"/><path fill="none" stroke="#EA4335" stroke-width="3.2" stroke-linejoin="round" d="m4.1 7 7.9 6 7.9-6"/>',
  'outlook': '<rect x="8" y="5" width="14" height="13" rx="1.6" fill="#28A8EA"/><path d="m9 7 6.5 4.8L21.5 7" fill="none" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/><rect x="2" y="7.5" width="11" height="11" rx="1.8" fill="#0F6CBD"/><ellipse cx="7.5" cy="13" rx="2.5" ry="2.8" fill="none" stroke="#fff" stroke-width="1.7"/>',
  'notion': '<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.8 16.5v-9l6.4 9v-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  'trello': '<rect x="2" y="2" width="20" height="20" rx="4" fill="#0C66E4"/><g fill="#fff"><rect x="5.6" y="5.6" width="5.2" height="12" rx="1.2"/><rect x="13.2" y="5.6" width="5.2" height="7.4" rx="1.2"/></g>',
  'linear': '<circle cx="12" cy="12" r="10" fill="#5E6AD2"/><path d="m3.2 13.6 7.2 7.2M3.4 9.4l11.2 11.2M5 6.4 17.6 19" fill="none" stroke="#fff" stroke-width="1.5"/>',
  'hubspot': '<g fill="none" stroke="#FF7A59" stroke-width="2.2"><circle cx="15" cy="14.5" r="4"/><path d="M15 10.5V6M11.8 12 6 7.2M12.2 17.4l-3.4 3"/></g><g fill="#FF7A59"><circle cx="15" cy="4.6" r="2"/><circle cx="5.4" cy="6.7" r="2.1"/><circle cx="8.4" cy="20.6" r="1.5"/></g>',
  'salesforce': '<g fill="#00A1E0"><circle cx="8.6" cy="10" r="4.1"/><circle cx="14.2" cy="9" r="4.1"/><circle cx="18" cy="12.4" r="4"/><circle cx="12.4" cy="14.2" r="4.6"/><circle cx="6" cy="13.4" r="3.8"/></g>',
  'gitlab': '<path fill="#E24329" d="m12 21-3.4-9.6h6.8z"/><path fill="#FC6D26" d="M12 21 2.6 14l1-2.6h5zM12 21l9.4-7-1-2.6h-5z"/><path fill="#FCA326" d="m3.6 11.4 2.5-7.6 2.5 7.6zM20.4 11.4l-2.5-7.6-2.5 7.6z"/>',
  'google-drive': '<path fill="#FBBC04" d="M8.6 3.2h6.8L22 14.7h-6.8z"/><path fill="#34A853" d="M8.6 3.2 12 9.1 5.4 20.6 2 14.7z"/><path fill="#4285F4" d="M8.8 14.7H22l-3.4 5.9H5.4z"/>',
  'dropbox': '<path fill="#0061FF" d="m7 3.4 5 3.2-5 3.2-5-3.2zM17 3.4l5 3.2-5 3.2-5-3.2zM7 9.8l5 3.2-5 3.2L2 13zM17 9.8l5 3.2-5 3.2-5-3.2zM12 14.2l5 3.2-5 3.2-5-3.2z"/>',
  'google-analytics': '<rect x="15.6" y="3" width="4.8" height="18" rx="2.4" fill="#F9AB00"/><rect x="9.6" y="9" width="4.8" height="12" rx="2.4" fill="#E37400"/><circle cx="6" cy="18.6" r="2.4" fill="#E37400"/>',
  'google-search-console': '<path d="m15 15 5.6 5.6" stroke="#34A853" stroke-width="3" stroke-linecap="round"/><circle cx="10" cy="10" r="7" fill="none" stroke="#4285F4" stroke-width="2.2"/><path d="M7.4 12.6v-2M10 12.6V7.4M12.6 12.6V9.2" stroke-width="1.7" stroke-linecap="round" stroke="#EA4335"/>',
}
const initial = computed(() => [...props.name.trim()][0]?.toUpperCase() ?? '?')
</script>

<template>
  <span class="flex shrink-0 items-center justify-center border" :class="size === 'sm' ? 'size-7 rounded-lg' : 'size-10 rounded-xl'" style="border-color: var(--border); background: var(--surface-2)" aria-hidden="true">
    <component :is="GENERIC[slug]" v-if="GENERIC[slug]" :class="[size === 'sm' ? 'size-4' : 'size-5.5', slug === 'github' ? '' : 'text-brand-600 dark:text-brand-300']" />
    <!-- Dessins fixes définis ci-dessus : aucun contenu reçu n'est inséré ici. -->
    <svg v-else-if="DRAWINGS[slug]" viewBox="0 0 24 24" :class="size === 'sm' ? 'size-4.5' : 'size-6'" v-html="DRAWINGS[slug]" />
    <span v-else class="font-semibold text-brand-600 dark:text-brand-300" :class="size === 'sm' ? 'text-xs' : 'text-base'">{{ initial }}</span>
  </span>
</template>
