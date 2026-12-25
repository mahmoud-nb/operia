<script setup lang="ts">
// Détail d'une exécution : pourquoi cet agent / ce modèle, outils appelés, livrable, évaluation.
const props = defineProps<{ runId: string | null }>()
const emit = defineEmits<{ close: [], changed: [] }>()
const { api, toast } = useApp()
const { t } = useI18n()

const run = ref<any>(null)
const rating = ref(0)
const feedback = ref('')

watch(() => props.runId, async (id) => {
  run.value = null
  if (!id) return
  run.value = await api(`/runs/${id}`)
  rating.value = run.value.rating ?? 0
  // Le commentaire automatique de l'orchestrateur n'est pas celui de l'utilisateur.
  feedback.value = /^\[(Orchestrateur|auto)\]/.test(run.value.feedback ?? '') ? '' : (run.value.feedback ?? '')
}, { immediate: true })

async function rate() {
  if (!rating.value) return toast(t('components.run.chooseRating'), 'error')
  await api(`/runs/${props.runId}/rate`, { method: 'POST', body: { rating: rating.value, feedback: feedback.value } })
  toast(t('components.run.thanks'), 'success')
  emit('changed')
}
</script>

<template>
  <Modal :open="Boolean(runId)" size="xl" @close="emit('close')">
    <template #title>
      <span v-if="run">{{ purposeLabel(run.purpose) }} · {{ agentLabel(run.agentSlug) }}</span>
      <span v-else>{{ t('app.loading') }}</span>
    </template>
    <div v-if="run" class="space-y-5">
      <div class="flex flex-wrap gap-2 text-xs">
        <StatusBadge :status="run.status" />
        <span class="badge">{{ run.provider }} · {{ run.model }}</span>
        <span v-if="run.skillSlug" class="badge">{{ skillLabel(run.skillSlug) }}</span>
        <span class="badge">{{ t('components.run.tokens', { input: formatTokens(run.inputTokens), output: formatTokens(run.outputTokens) }) }}</span>
        <span class="badge">{{ formatCost(run.cost) }}</span>
        <span class="badge">{{ formatDuration(run.durationMs) }}</span>
        <span class="badge">{{ formatDate(run.startedAt) }}</span>
      </div>

      <div v-if="run.rationale">
        <p class="label">{{ t('components.run.why') }}</p>
        <p class="whitespace-pre-wrap text-sm">{{ run.rationale }}</p>
      </div>

      <div v-if="run.error" class="rounded-lg bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{{ run.error }}</div>

      <details>
        <summary class="label cursor-pointer">{{ t('components.run.input') }}</summary>
        <p class="mt-1 whitespace-pre-wrap rounded-lg p-3 text-sm" style="background: var(--surface-2)">{{ run.input }}</p>
      </details>

      <div v-if="run.trace?.length">
        <p class="label">{{ t('components.run.tools', { n: run.trace.length }) }}</p>
        <div class="space-y-1.5">
          <details v-for="(item, index) in run.trace" :key="index" class="rounded-lg px-3 py-2 text-sm" style="background: var(--surface-2)">
            <summary class="cursor-pointer">
              <span class="font-mono text-xs">{{ item.tool }}</span>
              <span v-if="item.error" class="ms-2 text-xs text-red-500">{{ t('status.error') }}</span>
            </summary>
            <p class="label mt-2">{{ t('components.run.params') }}</p>
            <pre class="overflow-x-auto whitespace-pre-wrap text-xs">{{ item.input }}</pre>
            <p class="label mt-2">{{ t('components.run.result') }}</p>
            <pre class="overflow-x-auto whitespace-pre-wrap text-xs">{{ item.result }}</pre>
          </details>
        </div>
      </div>

      <div v-if="run.output">
        <p class="label">{{ t('components.mission.deliverable') }}</p>
        <div class="rounded-lg p-4" style="background: var(--surface-2)"><Md :source="run.output" /></div>
      </div>

      <div class="rounded-lg border p-4" style="border-color: var(--border)">
        <p class="text-sm font-medium">{{ t('components.run.rating') }}</p>
        <p class="muted mb-2 text-xs">
          {{ t('components.run.ratingHelp') }}
          <span v-if="run.autoScore"> {{ t('components.run.autoScore', { score: run.autoScore }) }}</span>
        </p>
        <Stars v-model="rating" />
        <label class="label mt-2" for="run-feedback">{{ t('components.run.feedback') }}</label>
        <textarea id="run-feedback" v-model="feedback" class="input" rows="2" />
        <button v-if="can('contributor')" class="btn btn-primary mt-2" @click="rate">{{ t('components.run.saveRating') }}</button>
      </div>
    </div>
  </Modal>
</template>
