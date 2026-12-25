<script setup lang="ts">
import { Undo2 } from 'lucide-vue-next'

// Ce que les clients ont répondu, au-dessus du texte à valider. Un accord ne vaut que pour le
// texte lu : s'il a changé depuis, c'est dit, et le texte accepté peut être repris.
const props = defineProps<{ reviews: Review[], pending: boolean, draft: string }>()
defineEmits<{ restore: [content: string] }>()
const { t } = useI18n()
const answered = computed(() => props.reviews.filter(review => review.answer))
const differs = (review: Review) => review.answer === 'approved' && review.content !== props.draft
</script>

<template>
  <ul v-if="answered.length" class="space-y-2">
    <li v-for="review in answered" :key="review.linkId" class="rounded-lg p-3 text-sm" :class="review.answer === 'approved' && !differs(review) ? 'bg-emerald-500/10' : 'bg-amber-500/10'">
      <p class="font-medium">
        {{ t(`approvals.review.answers.${review.answer}`, { name: review.recipient }) }}
        <span class="muted font-normal">· {{ formatDay(review.answeredAt!) }}<template v-if="review.local"> · {{ t('approvals.review.local') }}</template></span>
      </p>
      <p v-if="review.comment" class="mt-1 whitespace-pre-wrap" dir="auto">{{ review.comment }}</p>
      <div v-if="differs(review)" class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p>{{ t('approvals.review.differs') }}</p>
        <button v-if="pending && can('contributor')" class="btn btn-ghost !py-1 text-xs" type="button" @click="$emit('restore', review.content)"><Undo2 class="size-3.5 rtl:-scale-x-100" /> {{ t('approvals.review.restore') }}</button>
      </div>
    </li>
  </ul>
</template>
