<script setup lang="ts">
import { Bot, Brain, Plug, ShieldCheck, Sparkles, Zap } from 'lucide-vue-next'

// Architecture du business : orchestrateur → départements → agents → skills,
// et autour les piliers transverses (mémoire, connecteurs, hooks, gouvernance).
const { api, currentId } = useApp()
const data = ref<any>(null)
const focus = ref<string | null>(null)

async function load() {
  if (!currentId.value) return
  data.value = await api('/architecture')
}
onMounted(load)
watch(currentId, load)
useLive(['agent.', 'agents.'], load)

const COLORS: Record<string, string> = {
  sales: 'border-t-emerald-500',
  marketing: 'border-t-pink-500',
  product: 'border-t-violet-500',
  productivity: 'border-t-sky-500',
  it: 'border-t-slate-500',
  finance: 'border-t-amber-500',
}

const orchestrator = computed(() => data.value?.agents.find((a: any) => a.slug === 'orchestrator'))
const departments = computed(() => Object.entries<any>(data.value?.departments ?? {})
  .filter(([id]) => id !== 'orchestrator')
  .map(([id, meta]) => ({ id, ...meta, agents: data.value.agents.filter((a: any) => a.department === id) })))
const focusedSkills = computed(() => new Set<string>(data.value?.agents.find((a: any) => a.slug === focus.value)?.skills ?? []))
const skillUsers = (slug: string) => data.value.agents.filter((a: any) => a.skills.includes(slug)).length
const connectorGroups = computed(() => {
  const groups = new Map<string, any[]>()
  for (const connector of data.value?.connectors ?? []) groups.set(connector.category, [...(groups.get(connector.category) ?? []), connector])
  return [...groups.entries()]
})
</script>

<template>
  <div v-if="data">
    <PageHeader title="Architecture du business" subtitle="La disposition des agents, de leurs compétences et de ce qui les relie. Survolez un agent pour voir ses skills ; cliquez pour ouvrir sa fiche." />

    <!-- Orchestrateur -->
    <div class="flex flex-col items-center">
      <NuxtLink to="/agents/orchestrator" class="card w-full max-w-md border-t-4 border-t-brand-600 p-4 text-center transition hover:shadow-lg">
        <div class="mx-auto mb-2 flex size-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Sparkles class="size-5" /></div>
        <p class="text-sm font-semibold">{{ orchestrator?.name ?? 'Orchestrateur' }}</p>
        <p class="muted text-xs">Comprendre · Planifier · Déléguer · Contrôler · Apprendre</p>
        <p class="mt-2 text-xs"><span class="badge">{{ data.models.orchestrator?.label }}</span></p>
      </NuxtLink>
      <div class="h-6 w-px" style="background: var(--border)" />
      <div class="h-px w-[calc(100%-8rem)]" style="background: var(--border)" />
    </div>

    <!-- Départements et agents -->
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <section v-for="department in departments" :key="department.id" class="flex flex-col items-stretch">
        <div class="mx-auto h-4 w-px" style="background: var(--border)" />
        <div class="card flex-1 border-t-4 p-3" :class="COLORS[department.id]">
          <h2 class="text-sm font-semibold">{{ department.label }}</h2>
          <p class="muted mb-3 text-[11px] leading-snug">{{ department.focus }}</p>
          <p v-if="!department.agents.length" class="muted rounded-lg border border-dashed px-2 py-3 text-center text-[11px]" style="border-color: var(--border)">
            Aucun agent installé.<br><NuxtLink to="/agents" class="underline">En ajouter</NuxtLink>
          </p>
          <NuxtLink
            v-for="agent in department.agents"
            :key="agent.slug"
            :to="`/agents/${agent.slug}`"
            class="mb-2 block rounded-lg border p-2 transition hover:border-brand-400"
            :class="agent.enabled ? '' : 'opacity-50'"
            style="border-color: var(--border); background: var(--surface-2)"
            @mouseenter="focus = agent.slug"
            @mouseleave="focus = null"
          >
            <p class="flex items-center gap-1.5 text-xs font-semibold"><Bot class="size-3.5 shrink-0" /> <span class="truncate">{{ agent.name }}</span></p>
            <p class="muted mt-0.5 truncate text-[11px]">{{ data.models[agent.slug]?.label }}<span v-if="!agent.enabled"> · désactivé</span></p>
            <div class="mt-1.5 flex flex-wrap gap-1">
              <span v-for="skill in agent.skills" :key="skill" class="rounded px-1.5 py-0.5 text-[10px]" style="background: var(--surface)">{{ skill }}</span>
            </div>
          </NuxtLink>
        </div>
      </section>
    </div>

    <!-- Piliers transverses -->
    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><Sparkles class="size-4 text-brand-500" /> Skills <span class="badge">{{ data.skills.length }}</span></h2>
        <p class="muted mb-3 text-xs">Compétences réutilisables : un même skill peut servir plusieurs agents.</p>
        <div class="flex flex-wrap gap-1.5">
          <NuxtLink
            v-for="skill in data.skills"
            :key="skill.slug"
            :to="`/agents?skill=${skill.slug}`"
            class="rounded-lg border px-2 py-1 text-xs transition"
            :class="focusedSkills.has(skill.slug) ? 'border-brand-500 bg-brand-500/15 font-semibold' : focus ? 'opacity-40' : ''"
            style="border-color: var(--border)"
            :title="skill.description"
          >
            {{ skill.name }} <span class="muted">· {{ skillUsers(skill.slug) }}</span>
          </NuxtLink>
        </div>
      </section>

      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><Plug class="size-4 text-brand-500" /> Connecteurs</h2>
        <p class="muted mb-3 text-xs">Catalogue centralisé, indépendant des agents. Standard d'intégration : MCP.</p>
        <div v-for="[category, list] in connectorGroups" :key="category" class="mb-2 flex flex-wrap items-center gap-1.5">
          <span class="muted w-28 shrink-0 text-[11px]">{{ category }}</span>
          <NuxtLink v-for="connector in list" :key="connector.slug" to="/connectors" class="rounded-lg border px-2 py-0.5 text-xs" :class="connector.enabled ? 'border-emerald-500/50 bg-emerald-500/10' : 'opacity-60'" style="border-color: var(--border)">
            {{ connector.name }}
          </NuxtLink>
        </div>
      </section>

      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><Zap class="size-4 text-brand-500" /> Hooks <span class="badge">{{ data.hooks.filter((h: any) => h.enabled).length }} actifs</span></h2>
        <p class="muted mb-3 text-xs">Déclencheurs déterministes : événement → action, sans appel au modèle.</p>
        <NuxtLink v-for="hook in data.hooks" :key="hook.id" to="/automation" class="flex items-center gap-2 py-1 text-xs" :class="hook.enabled ? '' : 'opacity-50'">
          <span class="badge shrink-0">{{ data.hookEvents[hook.event] ?? hook.event }}</span>
          <span class="muted">→</span>
          <span class="truncate">{{ data.hookActions[hook.action]?.label ?? hook.action }}</span>
          <span class="muted ml-auto shrink-0">{{ hook.runs }}×</span>
        </NuxtLink>
      </section>

      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><ShieldCheck class="size-4 text-brand-500" /> Mémoire & gouvernance</h2>
        <p class="muted mb-3 text-xs">Tous les agents travaillent à partir de la même connaissance, avec des permissions différentes.</p>
        <NuxtLink to="/memory" class="mb-2 flex items-center gap-2 rounded-lg border p-2.5 text-sm transition hover:border-brand-400" style="border-color: var(--border)">
          <Brain class="size-4 shrink-0" /> Business Memory — documents Markdown et graphe de connaissance
        </NuxtLink>
        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div v-for="level in ['read', 'prepare', 'execute']" :key="level" class="rounded-lg p-2" style="background: var(--surface-2)">
            <p class="font-semibold">{{ { read: 'Lecture', prepare: 'Préparation', execute: 'Exécution' }[level as 'read'] }}</p>
            <p class="muted">{{ data.agents.filter((a: any) => a.permission === level).length }} agent(s)</p>
          </div>
        </div>
        <NuxtLink to="/approvals" class="muted mt-2 block text-xs hover:underline">Toute action externe passe par une validation humaine →</NuxtLink>
      </section>
    </div>
  </div>
</template>
