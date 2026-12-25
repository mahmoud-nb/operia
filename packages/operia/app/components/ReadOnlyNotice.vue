<script setup lang="ts">
import { Lock } from 'lucide-vue-next'

// Rappelle pourquoi les actions d'une page manquent, quand le rôle ne les permet pas.
const props = defineProps<{ role: Role }>()
const { t } = useI18n()
const roleName = computed(() => t(`team.roles.${props.role}.name`))
</script>

<template>
  <p v-if="!can(role)" class="muted mb-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm" style="background: var(--surface-2)"><Lock class="size-4 shrink-0" /> {{ t('team.readOnly', { role: roleName }) }}</p>
</template>
