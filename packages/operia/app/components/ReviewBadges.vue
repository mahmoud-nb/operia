<script setup lang="ts">
// Où en est un contenu avec les clients : envoyé, ouvert, accepté, à corriger.
const props = defineProps<{ reviews?: Review[], pending?: boolean }>()
const { t } = useI18n()
// Une fois la décision prise, une réponse qui n'est jamais venue n'apprend plus rien.
const shown = computed(() => (props.reviews ?? []).filter(review => props.pending || review.answer))
</script>

<template>
  <StatusBadge v-for="review in shown" :key="review.linkId" :label="t(`approvals.review.badges.${reviewBadge(review).key}`, { name: review.recipient })" :tone="reviewBadge(review).tone" />
</template>
