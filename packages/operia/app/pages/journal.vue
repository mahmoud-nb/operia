<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

// Journal d'activités : tâches réalisées, décisions prises, agent, skill, modèle,
// tokens consommés et estimation du coût.
const { api, currentId, toast } = useApp()

const tab = ref('runs')
const days = ref(30)
const data = ref<any>(null)
const runId = ref<string | null>(null)
const decision = ref<any>(null)

const tabs = computed(() => [
  { id: 'runs', label: 'Exécutions', count: data.value?.runs.length },
  { id: 'costs', label: 'Tokens et coûts' },
  { id: 'decisions', label: 'Décisions', count: data.value?.decisions.length },
])
const agentName = (slug: string) => data.value?.agents.find((a: any) => a.slug === slug)?.name ?? slug
const blocks = computed(() => [
  { title: 'Par agent', rows: data.value.byAgent as any[], label: (key: string) => agentName(key) },
  { title: 'Par modèle', rows: data.value.byModel as any[], label: (key: string) => key },
])
const missionTitle = (id: string | null) => data.value?.missions.find((m: any) => m.id === id)?.title ?? ''
const share = (cost: number, tokens: number) => {
  const totalCost = data.value.totals.cost
  const totalTokens = data.value.totals.inputTokens + data.value.totals.outputTokens
  return totalCost > 0 ? (cost / totalCost) * 100 : totalTokens > 0 ? (tokens / totalTokens) * 100 : 0
}

async function load() {
  if (!currentId.value) return
  data.value = await api('/journal', { query: { days: days.value } })
}

async function saveDecision() {
  await api('/decisions', { method: 'POST', body: decision.value })
  decision.value = null
  toast('Décision consignée.', 'success')
  await load()
}

onMounted(load)
watch([currentId, days], load)
useLive(['run.finished', 'decision.'], load, 800)
</script>

<template>
  <div v-if="data">
    <PageHeader title="Journal d'activités" subtitle="Qui a fait quoi, avec quel skill et quel modèle, pour combien de tokens et à quel coût estimé. Et le registre des décisions prises.">
      <select v-model.number="days" class="input !w-auto">
        <option :value="7">7 derniers jours</option>
        <option :value="30">30 derniers jours</option>
        <option :value="90">90 derniers jours</option>
        <option :value="3650">Depuis le début</option>
      </select>
    </PageHeader>

    <div class="mb-5 grid gap-3 sm:grid-cols-4">
      <div class="card p-3"><p class="muted text-xs">Exécutions</p><p class="text-lg font-semibold">{{ data.totals.runs }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Tokens en entrée</p><p class="text-lg font-semibold">{{ formatTokens(data.totals.inputTokens) }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Tokens en sortie</p><p class="text-lg font-semibold">{{ formatTokens(data.totals.outputTokens) }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Coût estimé</p><p class="text-lg font-semibold">{{ formatCost(data.totals.cost) }}</p></div>
    </div>

    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'runs'">
      <EmptyState v-if="!data.runs.length" title="Aucune exécution sur la période" />
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="muted text-left text-xs">
              <th class="px-4 py-2 font-medium">Date</th>
              <th class="px-4 py-2 font-medium">Agent</th>
              <th class="px-4 py-2 font-medium">Travail réalisé</th>
              <th class="px-4 py-2 font-medium">Skill</th>
              <th class="px-4 py-2 font-medium">Modèle</th>
              <th class="px-4 py-2 text-right font-medium">Tokens</th>
              <th class="px-4 py-2 text-right font-medium">Coût</th>
              <th class="px-4 py-2 font-medium">Note</th>
              <th class="px-4 py-2 font-medium">État</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="run in data.runs" :key="run.id" class="row-sep cursor-pointer hover:bg-[var(--surface-2)]" @click="runId = run.id">
              <td class="muted px-4 py-2 whitespace-nowrap">{{ formatDate(run.startedAt) }}</td>
              <td class="px-4 py-2 font-medium whitespace-nowrap">{{ agentName(run.agentSlug) }}</td>
              <td class="max-w-xs px-4 py-2">
                <span class="block truncate">{{ PURPOSE_LABELS[run.purpose] ?? run.purpose }}</span>
                <span class="muted block truncate text-xs">{{ missionTitle(run.missionId) || run.input }}</span>
              </td>
              <td class="muted px-4 py-2 whitespace-nowrap">{{ run.skillSlug || '—' }}</td>
              <td class="muted px-4 py-2 whitespace-nowrap">{{ run.model }}</td>
              <td class="muted px-4 py-2 text-right whitespace-nowrap">{{ formatTokens(run.inputTokens) }} / {{ formatTokens(run.outputTokens) }}</td>
              <td class="px-4 py-2 text-right whitespace-nowrap">{{ formatCost(run.cost) }}</td>
              <td class="px-4 py-2 whitespace-nowrap text-amber-500">{{ run.rating ?? run.autoScore ? `★ ${run.rating ?? run.autoScore}` : '' }}</td>
              <td class="px-4 py-2"><StatusBadge :status="run.status" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <template v-else-if="tab === 'costs'">
      <div class="grid gap-5 lg:grid-cols-2">
        <section v-for="block in blocks" :key="block.title" class="card p-4">
          <h2 class="mb-3 text-sm font-semibold">{{ block.title }}</h2>
          <p v-if="!block.rows.length" class="muted text-sm">Aucune donnée.</p>
          <div v-for="row in block.rows" :key="row.key" class="mb-3 last:mb-0">
            <div class="flex items-baseline justify-between gap-2 text-sm">
              <span class="truncate font-medium">{{ block.label(row.key) }}</span>
              <span class="muted shrink-0 text-xs">{{ row.runs }} exéc. · {{ formatTokens(row.tokens) }} tokens · <strong>{{ formatCost(row.cost) }}</strong></span>
            </div>
            <div class="mt-1 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
              <div class="h-full rounded-full bg-brand-500" :style="{ width: `${share(row.cost, row.tokens)}%` }" />
            </div>
          </div>
        </section>
      </div>
      <p class="muted mt-3 text-xs">Les coûts sont des estimations calculées à partir des tarifs renseignés pour chaque modèle (Réglages → Modèles). Un modèle sans tarif compte pour 0.</p>
    </template>

    <template v-else>
      <div class="mb-3 flex justify-end">
        <button class="btn btn-primary" @click="decision = { title: '', context: '', decision: '', rationale: '' }"><Plus class="size-4" /> Consigner une décision</button>
      </div>
      <EmptyState v-if="!data.decisions.length" title="Aucune décision consignée" text="Les décisions importantes sont enregistrées ici par vous ou par l'orchestrateur, avec leur justification." />
      <div class="space-y-3">
        <article v-for="item in data.decisions" :key="item.id" class="card p-4">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">{{ item.title }}</h3>
            <span class="muted shrink-0 text-xs">{{ item.madeBy === 'user' ? 'Vous' : item.madeBy }} · {{ formatDate(item.createdAt) }}</span>
          </div>
          <p v-if="item.context" class="muted mt-1 text-xs">Contexte : {{ item.context }}</p>
          <p class="mt-1 text-sm">{{ item.decision }}</p>
          <p v-if="item.rationale" class="muted mt-1 text-sm">Pourquoi : {{ item.rationale }}</p>
        </article>
      </div>
    </template>

    <RunDetail :run-id="runId" @close="runId = null" @changed="load" />

    <Modal :open="Boolean(decision)" size="md" title="Consigner une décision" @close="decision = null">
      <div v-if="decision" class="space-y-3">
        <div><label class="label">Titre</label><input v-model="decision.title" class="input"></div>
        <div><label class="label">Contexte</label><input v-model="decision.context" class="input"></div>
        <div><label class="label">Décision</label><textarea v-model="decision.decision" class="input" rows="3" /></div>
        <div><label class="label">Justification</label><textarea v-model="decision.rationale" class="input" rows="2" /></div>
      </div>
      <template #footer>
        <button class="btn" @click="decision = null">Annuler</button>
        <button class="btn btn-primary" :disabled="!decision?.title.trim()" @click="saveDecision">Enregistrer</button>
      </template>
    </Modal>
  </div>
</template>
