<script setup lang="ts">
import { RefreshCw, Sparkles } from 'lucide-vue-next'

// Business Advisor : conseils pertinents, priorisés, explicables. Chaque conseil
// dit pourquoi il existe et propose une action.
const { api, currentId, toast } = useApp()

const insights = ref<any[]>([])
const tab = ref('new')
const reviewing = ref(false)
const review = ref('')

const KIND: Record<string, { label: string, tone: any }> = {
  gap: { label: 'Information manquante', tone: 'amber' },
  opportunity: { label: 'Opportunité', tone: 'green' },
  risk: { label: 'Risque', tone: 'red' },
  improvement: { label: "Amélioration de l'outil", tone: 'violet' },
  cost: { label: 'Coût', tone: 'blue' },
  system: { label: 'Système', tone: 'gray' },
}
const ACTION: Record<string, string> = {
  ask: "Ajouter aux questions",
  workflow: 'Préparer la mission',
  improve_agent: "Proposer une révision de l'agent",
  open: 'Ouvrir',
}

const list = computed(() => insights.value.filter(i => (tab.value === 'new' ? i.status === 'new' : i.status !== 'new')))
const tabs = computed(() => [
  { id: 'new', label: 'À traiter', count: insights.value.filter(i => i.status === 'new').length },
  { id: 'archive', label: 'Traités et écartés' },
])

async function load() {
  if (!currentId.value) return
  insights.value = await api('/insights')
}

async function scan() {
  const result = await api('/advisor/scan', { method: 'POST' })
  toast(`Analyse terminée : ${result.created} nouveau(x), ${result.resolved} résolu(s).`, 'success')
  await load()
}

async function strategic() {
  reviewing.value = true
  review.value = ''
  try {
    const result = await api('/advisor/review', { method: 'POST' })
    review.value = result.summary
    toast(`Revue terminée : ${result.created} conseil(s) ajouté(s).`, 'success')
    await load()
  }
  finally {
    reviewing.value = false
  }
}

async function apply(insight: any) {
  const result = await api(`/insights/${insight.id}/apply`, { method: 'POST' })
  if (result.kind === 'mission') toast('Plan proposé : validez-le dans la conversation.', 'success')
  if (result.kind === 'approval') toast('Révision proposée : à valider dans Validations.', 'success')
  if (result.kind === 'question') toast('Question ajoutée à la mémoire.', 'success')
  await load()
  if (result.to) navigateTo(result.to)
}

async function setStatus(insight: any, status: string) {
  await api(`/insights/${insight.id}`, { method: 'POST', body: { status } })
  await load()
}

onMounted(load)
watch(currentId, load)
useLive(['insights.', 'insight.'], load)
</script>

<template>
  <div>
    <PageHeader title="Conseils" subtitle="Le mode proactif de l'orchestrateur : informations manquantes, opportunités, risques et améliorations de l'outil. La détection courante est déterministe et gratuite ; la revue stratégique fait appel au modèle.">
      <button class="btn" @click="scan"><RefreshCw class="size-4" /> Réanalyser</button>
      <button class="btn btn-primary" :disabled="reviewing" @click="strategic"><Sparkles class="size-4" /> {{ reviewing ? 'Revue en cours…' : 'Revue stratégique' }}</button>
    </PageHeader>

    <div v-if="review" class="card mb-5 p-4">
      <p class="label">Dernière revue stratégique</p>
      <Md :source="review" />
    </div>

    <Tabs v-model="tab" :tabs="tabs" />
    <EmptyState v-if="!list.length" :title="tab === 'new' ? 'Aucun conseil en attente' : 'Aucun conseil archivé'" text="L'Advisor ne crée un conseil que lorsqu'il y a quelque chose à décider." />

    <div class="space-y-3">
      <article v-for="insight in list" :key="insight.id" class="card p-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="size-2 rounded-full" :class="insight.priority === 1 ? 'bg-red-500' : insight.priority === 2 ? 'bg-amber-500' : 'bg-slate-400'" :title="`Priorité ${insight.priority}`" />
          <StatusBadge :label="KIND[insight.kind]?.label ?? insight.kind" :tone="KIND[insight.kind]?.tone" />
          <StatusBadge v-if="insight.status !== 'new'" :status="insight.status" />
          <span class="muted ml-auto text-xs">{{ insight.origin === 'advisor' ? 'Détection automatique' : insight.origin }} · {{ timeAgo(insight.createdAt) }}</span>
        </div>
        <h3 class="mt-2 text-sm font-semibold">{{ insight.title }}</h3>
        <p class="mt-1 text-sm">{{ insight.detail }}</p>
        <p v-if="insight.why" class="muted mt-2 text-xs"><strong>Pourquoi ce conseil :</strong> {{ insight.why }}</p>
        <div v-if="insight.status === 'new'" class="mt-3 flex flex-wrap gap-2">
          <button v-if="insight.action?.type" class="btn btn-primary" @click="apply(insight)">{{ ACTION[insight.action.type] ?? 'Appliquer' }}</button>
          <button class="btn" @click="setStatus(insight, 'done')">Marquer comme traité</button>
          <button class="btn btn-ghost" @click="setStatus(insight, 'dismissed')">Écarter</button>
        </div>
        <button v-else class="btn btn-ghost mt-2 !px-0 text-xs" @click="setStatus(insight, 'new')">Rouvrir</button>
      </article>
    </div>
  </div>
</template>
