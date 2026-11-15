<script setup lang="ts">
import { ArrowRight, MessageSquare } from 'lucide-vue-next'

const { api, currentId } = useApp()
const data = ref<any>(null)

async function load() {
  if (!currentId.value) return
  data.value = await api('/dashboard')
}
onMounted(load)
watch(currentId, load)
useLive(['mission.', 'task.', 'approval.', 'insights.', 'memory.', 'entity.', 'business.', 'roadmap.', 'question.'], load, 600)

const tone = (score: number) => (score >= 80 ? 'text-emerald-500' : score >= 50 ? 'text-amber-500' : 'text-red-500')
const KIND: Record<string, string> = { gap: 'Information manquante', opportunity: 'Opportunité', risk: 'Risque', improvement: 'Amélioration', cost: 'Coût', system: 'Système' }
</script>

<template>
  <div v-if="data">
    <PageHeader :title="data.business.name" :subtitle="data.business.tagline || data.business.activity">
      <NuxtLink to="/chat" class="btn btn-primary"><MessageSquare class="size-4" /> Parler à l'orchestrateur</NuxtLink>
    </PageHeader>

    <NuxtLink v-if="data.business.status !== 'active'" to="/onboarding" class="mb-5 flex items-center justify-between rounded-xl bg-amber-500/15 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
      <span><strong>Initialisation en cours.</strong> Terminez le parcours pour activer les objectifs, le roadmap et les agents.</span>
      <ArrowRight class="size-4" />
    </NuxtLink>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <NuxtLink to="/memory" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">Complétude du contexte</p>
        <p class="mt-1 text-2xl font-semibold" :class="tone(data.completeness.score)">{{ data.completeness.score }} %</p>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
          <div class="h-full rounded-full bg-brand-500" :style="{ width: `${data.completeness.score}%` }" />
        </div>
        <p class="muted mt-2 text-xs">{{ data.counts.questions }} question(s) ouverte(s)</p>
      </NuxtLink>
      <NuxtLink to="/approvals" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">Validations en attente</p>
        <p class="mt-1 text-2xl font-semibold">{{ data.counts.approvals }}</p>
        <p class="muted mt-2 text-xs">Publications, emails et décisions à valider</p>
      </NuxtLink>
      <NuxtLink to="/tasks" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">Tâches ouvertes</p>
        <p class="mt-1 text-2xl font-semibold">{{ data.counts.tasks }}</p>
        <p class="muted mt-2 text-xs">{{ data.counts.agents }} agent(s) actif(s)</p>
      </NuxtLink>
      <NuxtLink to="/journal" class="card p-4 transition hover:border-brand-400">
        <p class="muted text-xs">Coût estimé sur 7 jours</p>
        <p class="mt-1 text-2xl font-semibold">{{ formatCost(data.week.cost) }}</p>
        <p class="muted mt-2 text-xs">{{ data.week.runs }} exécution(s) · {{ formatTokens(data.week.tokens) }} tokens</p>
      </NuxtLink>
    </div>

    <div class="mt-5 grid gap-5 lg:grid-cols-3">
      <div class="space-y-5 lg:col-span-2">
        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">Alertes et conseils</h2>
            <NuxtLink to="/advisor" class="muted text-xs hover:underline">Tout voir ({{ data.counts.insights }})</NuxtLink>
          </div>
          <p v-if="!data.insights.length" class="muted row-sep px-4 py-4 text-sm">Rien à signaler : le contexte est sain.</p>
          <NuxtLink v-for="insight in data.insights" :key="insight.id" to="/advisor" class="row-sep flex items-start gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="insight.priority === 1 ? 'bg-red-500' : insight.priority === 2 ? 'bg-amber-500' : 'bg-slate-400'" />
            <span class="min-w-0">
              <span class="block text-sm font-medium">{{ insight.title }}</span>
              <span class="muted block truncate text-xs">{{ KIND[insight.kind] }} · {{ insight.why }}</span>
            </span>
          </NuxtLink>
        </section>

        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">À valider</h2>
            <NuxtLink to="/approvals" class="muted text-xs hover:underline">Ouvrir les validations</NuxtLink>
          </div>
          <p v-if="!data.approvals.length" class="muted row-sep px-4 py-4 text-sm">Aucune action en attente de votre décision.</p>
          <NuxtLink v-for="item in data.approvals" :key="item.id" to="/approvals" class="row-sep flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium">{{ item.title }}</span>
              <span class="muted block truncate text-xs">{{ item.summary }}</span>
            </span>
            <span class="muted shrink-0 text-xs">{{ timeAgo(item.createdAt) }}</span>
          </NuxtLink>
        </section>

        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">Missions récentes</h2>
            <NuxtLink to="/activity" class="muted text-xs hover:underline">Centre d'activité</NuxtLink>
          </div>
          <p v-if="!data.missions.length" class="muted row-sep px-4 py-4 text-sm">Aucune mission pour l'instant. Demandez par exemple à l'orchestrateur : « Je veux trouver de nouveaux clients ».</p>
          <NuxtLink v-for="mission in data.missions" :key="mission.id" to="/activity" class="row-sep flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-2)]">
            <span class="min-w-0 truncate text-sm">{{ mission.title }}</span>
            <span class="flex shrink-0 items-center gap-2">
              <span class="muted text-xs">{{ mission.tasks.filter((t: any) => t.status === 'done').length }}/{{ mission.tasks.length }} étapes</span>
              <StatusBadge :status="mission.status" />
            </span>
          </NuxtLink>
        </section>
      </div>

      <div class="space-y-5">
        <section class="card">
          <h2 class="px-4 py-3 text-sm font-semibold">Objectifs</h2>
          <p v-if="!data.goals.length" class="muted row-sep px-4 py-4 text-sm">Aucun objectif défini.</p>
          <div v-for="goal in data.goals" :key="goal.id" class="row-sep px-4 py-3">
            <p class="text-sm font-medium">{{ goal.name }}</p>
            <p class="muted text-xs">{{ [goal.data?.metric, goal.data?.target].filter(Boolean).join(' : ') }}<span v-if="goal.data?.deadline"> · {{ goal.data.deadline }}</span></p>
          </div>
        </section>

        <section class="card">
          <div class="flex items-center justify-between px-4 py-3">
            <h2 class="text-sm font-semibold">Prochaines tâches</h2>
            <NuxtLink to="/tasks" class="muted text-xs hover:underline">Roadmap</NuxtLink>
          </div>
          <p v-if="!data.tasks.length" class="muted row-sep px-4 py-4 text-sm">Aucune tâche ouverte.</p>
          <div v-for="task in data.tasks" :key="task.id" class="row-sep px-4 py-2.5">
            <p class="text-sm">{{ task.title }}</p>
            <p class="muted text-xs">{{ task.agentSlug || 'Vous' }}<span v-if="task.horizon"> · {{ { now: 'maintenant', next: 'ensuite', later: 'plus tard' }[task.horizon as 'now'] }}</span></p>
          </div>
        </section>

        <section class="card">
          <h2 class="px-4 py-3 text-sm font-semibold">Fil d'activité</h2>
          <p v-if="!data.events.length" class="muted row-sep px-4 py-4 text-sm">Rien encore.</p>
          <div v-for="event in data.events" :key="event.id" class="row-sep px-4 py-2">
            <p class="text-xs"><span class="font-medium">{{ EVENT_LABELS[event.type] ?? event.type }}</span> <span class="muted">· {{ event.payload.title ?? event.payload.name ?? '' }}</span></p>
            <p class="muted text-[11px]">{{ timeAgo(event.createdAt) }}</p>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
