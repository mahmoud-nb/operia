<script setup lang="ts">
// Détail d'une exécution : pourquoi cet agent / ce modèle, outils appelés, livrable, évaluation.
const props = defineProps<{ runId: string | null }>()
const emit = defineEmits<{ close: [], changed: [] }>()
const { api, toast } = useApp()

const run = ref<any>(null)
const rating = ref(0)
const feedback = ref('')

watch(() => props.runId, async (id) => {
  run.value = null
  if (!id) return
  run.value = await api(`/runs/${id}`)
  rating.value = run.value.rating ?? 0
  feedback.value = run.value.feedback?.startsWith('[Orchestrateur]') ? '' : (run.value.feedback ?? '')
}, { immediate: true })

async function rate() {
  if (!rating.value) return toast('Choisissez une note de 1 à 5.', 'error')
  await api(`/runs/${props.runId}/rate`, { method: 'POST', body: { rating: rating.value, feedback: feedback.value } })
  toast('Merci : ce retour alimente l’évaluation de l’agent.', 'success')
  emit('changed')
}
</script>

<template>
  <Modal :open="Boolean(runId)" size="xl" @close="emit('close')">
    <template #title>
      <span v-if="run">{{ PURPOSE_LABELS[run.purpose] ?? run.purpose }} · {{ run.agentSlug }}</span>
      <span v-else>Chargement…</span>
    </template>
    <div v-if="run" class="space-y-5">
      <div class="flex flex-wrap gap-2 text-xs">
        <StatusBadge :status="run.status" />
        <span class="badge">{{ run.provider }} · {{ run.model }}</span>
        <span v-if="run.skillSlug" class="badge">skill · {{ run.skillSlug }}</span>
        <span class="badge">{{ formatTokens(run.inputTokens) }} entrée · {{ formatTokens(run.outputTokens) }} sortie</span>
        <span class="badge">{{ formatCost(run.cost) }}</span>
        <span class="badge">{{ formatDuration(run.durationMs) }}</span>
        <span class="badge">{{ formatDate(run.startedAt) }}</span>
      </div>

      <div v-if="run.rationale">
        <p class="label">Pourquoi cet agent et ce modèle</p>
        <p class="whitespace-pre-wrap text-sm">{{ run.rationale }}</p>
      </div>

      <div v-if="run.error" class="rounded-lg bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{{ run.error }}</div>

      <details>
        <summary class="label cursor-pointer">Consigne reçue</summary>
        <p class="mt-1 whitespace-pre-wrap rounded-lg p-3 text-sm" style="background: var(--surface-2)">{{ run.input }}</p>
      </details>

      <div v-if="run.trace?.length">
        <p class="label">Outils appelés ({{ run.trace.length }})</p>
        <div class="space-y-1.5">
          <details v-for="(item, index) in run.trace" :key="index" class="rounded-lg px-3 py-2 text-sm" style="background: var(--surface-2)">
            <summary class="cursor-pointer">
              <span class="font-mono text-xs">{{ item.tool }}</span>
              <span v-if="item.error" class="ml-2 text-xs text-red-500">erreur</span>
            </summary>
            <p class="label mt-2">Paramètres</p>
            <pre class="overflow-x-auto whitespace-pre-wrap text-xs">{{ item.input }}</pre>
            <p class="label mt-2">Résultat</p>
            <pre class="overflow-x-auto whitespace-pre-wrap text-xs">{{ item.result }}</pre>
          </details>
        </div>
      </div>

      <div v-if="run.output">
        <p class="label">Livrable</p>
        <div class="rounded-lg p-4" style="background: var(--surface-2)"><Md :source="run.output" /></div>
      </div>

      <div class="rounded-lg border p-4" style="border-color: var(--border)">
        <p class="text-sm font-medium">Votre évaluation</p>
        <p class="muted mb-2 text-xs">
          Les notes mesurent la performance de l'agent. En dessous de 3,2 de moyenne, l'orchestrateur propose de réviser ses instructions — avec votre validation.
          <span v-if="run.autoScore"> Note de l'orchestrateur : {{ run.autoScore }}/5.</span>
        </p>
        <Stars v-model="rating" />
        <label class="label mt-2" for="run-feedback">Commentaire (facultatif) — ce qui était bien, ce qui manquait</label>
        <textarea id="run-feedback" v-model="feedback" class="input" rows="2" />
        <button class="btn btn-primary mt-2" @click="rate">Enregistrer l'évaluation</button>
      </div>
    </div>
  </Modal>
</template>
