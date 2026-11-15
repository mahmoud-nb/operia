<script setup lang="ts">
import { ArrowLeft, History, Sparkles, Trash2 } from 'lucide-vue-next'

// Fiche d'un agent : mission, instructions, modèle, skills, outils, permissions,
// tâches, statistiques, historique d'exécution et versions.
const { api, currentId, toast } = useApp()
const route = useRoute()
const slug = computed(() => String(route.params.slug))

const data = ref<any>(null)
const meta = ref<any>(null)
const providers = ref<any[]>([])
const form = ref<any>(null)
const tab = ref('config')
const runId = ref<string | null>(null)
const saving = ref(false)
const improving = ref(false)

const tabs = computed(() => [
  { id: 'config', label: 'Configuration' },
  { id: 'history', label: "Historique d'exécution", count: data.value?.runs.length },
  { id: 'tasks', label: 'Tâches', count: data.value?.tasks.length },
  { id: 'versions', label: 'Versions', count: data.value?.versions.length },
])
const dirty = computed(() => form.value && JSON.stringify(form.value) !== JSON.stringify(snapshot(data.value.agent)))
const modelOptions = computed(() => providers.value.filter(p => p.enabled && (p.hasKey || p.keyless)).flatMap(p => p.models.map((m: any) => ({ value: `${p.id}:${m.id}`, label: `${p.name} — ${m.label}` }))))
const toolGroups = computed(() => {
  const groups = new Map<string, any[]>()
  for (const tool of meta.value?.tools ?? []) groups.set(tool.group, [...(groups.get(tool.group) ?? []), tool])
  return [...groups.entries()]
})
const GROUP: Record<string, string> = { memory: 'Mémoire', web: 'Web', work: 'Travail', governance: 'Gouvernance' }

function snapshot(agent: any) {
  return {
    name: agent.name,
    role: agent.role,
    mission: agent.mission,
    instructions: agent.instructions,
    modelTier: agent.modelTier,
    model: agent.model,
    skills: [...agent.skills],
    tools: [...agent.tools],
    connectors: [...agent.connectors],
    permission: agent.permission,
    criteria: [...agent.criteria],
  }
}

async function load() {
  if (!currentId.value) return
  const [detail, list, providerData] = await Promise.all([api(`/agents/${slug.value}`), api('/agents'), api('/providers')])
  data.value = detail
  meta.value = list
  providers.value = providerData.providers
  form.value = snapshot(detail.agent)
}

function toggleIn(list: string[], value: string) {
  const index = list.indexOf(value)
  if (index >= 0) list.splice(index, 1)
  else list.push(value)
}

async function save() {
  saving.value = true
  try {
    await api(`/agents/${slug.value}`, { method: 'PATCH', body: { ...form.value, reason: 'Modification depuis l’Agent Studio' } })
    toast('Agent mis à jour : une nouvelle version a été créée.', 'success')
    await load()
  }
  finally {
    saving.value = false
  }
}

async function rollback(version: number) {
  await api(`/agents/${slug.value}/rollback`, { method: 'POST', body: { version } })
  toast(`Retour à la version ${version} effectué.`, 'success')
  await load()
}

async function improve() {
  improving.value = true
  try {
    await api(`/agents/${slug.value}/improve`, { method: 'POST' })
    toast('Révision proposée : relisez-la dans Validations.', 'success')
    navigateTo('/approvals')
  }
  finally {
    improving.value = false
  }
}

async function remove() {
  if (!confirm(`Supprimer définitivement l'agent « ${data.value.agent.name} » ?`)) return
  await api(`/agents/${slug.value}`, { method: 'DELETE' })
  navigateTo('/agents')
}

onMounted(load)
watch([currentId, slug], load)
</script>

<template>
  <div v-if="data && form">
    <NuxtLink to="/agents" class="muted mb-3 inline-flex items-center gap-1 text-sm hover:underline"><ArrowLeft class="size-4" /> Agent Studio</NuxtLink>
    <PageHeader :title="data.agent.name" :subtitle="data.agent.mission">
      <StatusBadge :label="data.agent.enabled ? 'Actif' : 'Désactivé'" :tone="data.agent.enabled ? 'green' : 'gray'" />
      <span class="badge">{{ meta.departments[data.agent.department]?.label }}</span>
      <span class="badge">version {{ data.agent.version }}</span>
      <span class="badge">origine : {{ data.agent.origin }}</span>
    </PageHeader>

    <div class="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <div class="card p-3"><p class="muted text-xs">Exécutions</p><p class="text-lg font-semibold">{{ data.stats?.runs ?? 0 }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Taux de réussite</p><p class="text-lg font-semibold">{{ data.stats?.runs ? `${Math.round((1 - data.stats.failed / data.stats.runs) * 100)} %` : '—' }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Note (vous · orchestrateur)</p><p class="text-lg font-semibold">{{ data.stats?.rating?.toFixed(1) ?? '—' }} · {{ data.stats?.autoScore?.toFixed(1) ?? '—' }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Durée moyenne</p><p class="text-lg font-semibold">{{ data.stats?.runs ? formatDuration(data.stats.avgMs) : '—' }}</p></div>
      <div class="card p-3"><p class="muted text-xs">Coût cumulé</p><p class="text-lg font-semibold">{{ formatCost(data.stats?.cost) }}</p></div>
    </div>

    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'config'">
      <div class="grid gap-5 lg:grid-cols-3">
        <div class="space-y-4 lg:col-span-2">
          <div class="card space-y-3 p-4">
            <div class="grid gap-3 sm:grid-cols-2">
              <div><label class="label">Nom</label><input v-model="form.name" class="input"></div>
              <div><label class="label">Rôle</label><input v-model="form.role" class="input"></div>
            </div>
            <div><label class="label">Mission</label><textarea v-model="form.mission" class="input" rows="2" /></div>
            <div>
              <label class="label">Instructions</label>
              <textarea v-model="form.instructions" class="input font-mono text-[13px] leading-relaxed" rows="18" />
            </div>
            <div>
              <label class="label">Critères de performance (un par ligne)</label>
              <textarea :value="form.criteria.join('\n')" class="input" rows="4" @input="form.criteria = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" />
            </div>
          </div>
        </div>

        <div class="space-y-4">
          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">Modèle</h3>
            <label class="label">Niveau requis</label>
            <select v-model="form.modelTier" class="input">
              <option v-for="(tier, id) in meta.tiers" :key="id" :value="id">{{ tier.label }} — {{ tier.use }}</option>
            </select>
            <label class="label mt-3">Modèle imposé (facultatif)</label>
            <select v-model="form.model" class="input">
              <option value="">Automatique, selon le niveau</option>
              <option v-for="option in modelOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <div class="mt-3 rounded-lg p-2.5 text-xs" style="background: var(--surface-2)">
              <p><strong>Modèle utilisé :</strong> {{ data.model?.label }}</p>
              <p class="muted mt-0.5">{{ data.model?.reason }}</p>
            </div>
          </div>

          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">Permissions</h3>
            <label v-for="(level, id) in meta.levels" :key="id" class="mb-2 flex cursor-pointer items-start gap-2 text-sm">
              <input v-model="form.permission" type="radio" :value="id" class="mt-1">
              <span><strong>{{ level.label }}</strong><span class="muted block text-xs">{{ level.description }}</span></span>
            </label>
          </div>

          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">Skills</h3>
            <label v-for="skill in meta.skills" :key="skill.slug" class="flex cursor-pointer items-start gap-2 py-1 text-sm" :title="skill.description">
              <input type="checkbox" :checked="form.skills.includes(skill.slug)" class="mt-1" @change="toggleIn(form.skills, skill.slug)">
              <span>{{ skill.name }}</span>
            </label>
          </div>

          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">Outils autorisés</h3>
            <div v-for="[group, tools] in toolGroups" :key="group" class="mb-2">
              <p class="label">{{ GROUP[group] ?? group }}</p>
              <label v-for="tool in tools" :key="tool.name" class="flex cursor-pointer items-start gap-2 py-0.5 text-sm" :title="tool.description">
                <input type="checkbox" :checked="form.tools.includes(tool.name)" class="mt-1" @change="toggleIn(form.tools, tool.name)">
                <span>{{ tool.label }} <span class="muted text-xs">· {{ meta.levels[tool.level]?.label }}</span></span>
              </label>
            </div>
            <template v-if="meta.connectors.length">
              <p class="label mt-3">Connecteurs MCP</p>
              <label v-for="connector in meta.connectors" :key="connector.slug" class="flex cursor-pointer items-start gap-2 py-0.5 text-sm">
                <input type="checkbox" :checked="form.connectors.includes(connector.slug)" class="mt-1" @change="toggleIn(form.connectors, connector.slug)">
                <span>{{ connector.name }} <span class="muted text-xs">· {{ connector.tools.length }} outil(s)</span></span>
              </label>
            </template>
            <p v-else class="muted mt-2 text-xs">Aucun connecteur MCP actif. <NuxtLink to="/connectors" class="underline">En configurer</NuxtLink></p>
          </div>
        </div>
      </div>

      <div class="sticky bottom-0 mt-5 flex flex-wrap items-center gap-2 border-t py-3" style="background: var(--bg); border-color: var(--border)">
        <button v-if="slug !== 'orchestrator'" class="btn btn-ghost text-red-500" @click="remove"><Trash2 class="size-4" /> Supprimer</button>
        <button class="btn" :disabled="improving" title="L'orchestrateur propose une révision des instructions à partir des évaluations et des refus. Vous validez avant application." @click="improve">
          <Sparkles class="size-4" /> {{ improving ? 'Analyse des retours…' : 'Proposer une amélioration' }}
        </button>
        <span class="flex-1" />
        <button class="btn" :disabled="!dirty" @click="form = snapshot(data.agent)">Annuler les changements</button>
        <button class="btn btn-primary" :disabled="!dirty || saving" @click="save">Enregistrer (nouvelle version)</button>
      </div>
    </template>

    <template v-else-if="tab === 'history'">
      <EmptyState v-if="!data.runs.length" title="Aucune exécution" text="Cet agent n'a pas encore travaillé." />
      <div v-else class="card">
        <button v-for="run in data.runs" :key="run.id" class="flex w-full items-start gap-3 px-4 py-3 text-left not-first:row-sep hover:bg-[var(--surface-2)]" @click="runId = run.id">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ PURPOSE_LABELS[run.purpose] ?? run.purpose }}<span v-if="run.skillSlug" class="muted font-normal"> · {{ run.skillSlug }}</span></p>
            <p class="muted truncate text-xs">{{ run.input }}</p>
            <p v-if="run.rationale" class="mt-1 line-clamp-2 text-xs"><span class="muted">Pourquoi :</span> {{ run.rationale }}</p>
            <p v-if="run.error" class="text-xs text-red-500">{{ run.error }}</p>
          </div>
          <div class="shrink-0 text-right text-xs">
            <StatusBadge :status="run.status" />
            <p class="muted mt-1">{{ run.model }} · {{ formatCost(run.cost) }}</p>
            <p class="muted">{{ formatDate(run.startedAt) }}</p>
            <p v-if="run.rating || run.autoScore" class="text-amber-500">★ {{ run.rating ?? run.autoScore }}/5</p>
          </div>
        </button>
      </div>
    </template>

    <template v-else-if="tab === 'tasks'">
      <EmptyState v-if="!data.tasks.length" title="Aucune tâche" text="Les tâches confiées à cet agent apparaîtront ici." />
      <div v-else class="card">
        <div v-for="task in data.tasks" :key="task.id" class="flex items-center gap-3 px-4 py-2.5 not-first:row-sep">
          <span class="min-w-0 flex-1 truncate text-sm">{{ task.title }}</span>
          <span class="muted text-xs">{{ timeAgo(task.updatedAt) }}</span>
          <StatusBadge :status="task.status" />
        </div>
      </div>
    </template>

    <template v-else>
      <p class="muted mb-3 text-sm">Chaque modification du comportement de l'agent archive la version précédente. Rien n'est modifié automatiquement : les révisions proposées par l'orchestrateur passent par votre validation.</p>
      <EmptyState v-if="!data.versions.length" title="Version initiale" text="Aucune modification depuis l'installation." />
      <div v-else class="card">
        <div v-for="version in data.versions" :key="version.id" class="flex items-start gap-3 px-4 py-3 not-first:row-sep">
          <History class="muted mt-0.5 size-4 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">Version {{ version.version }} <span class="muted font-normal">· remplacée le {{ formatDate(version.createdAt) }}</span></p>
            <p class="muted text-xs">Motif du changement : {{ version.reason }}</p>
            <details class="mt-1"><summary class="cursor-pointer text-xs underline">Voir les instructions de cette version</summary><pre class="mt-1 overflow-x-auto rounded-lg p-3 text-xs whitespace-pre-wrap" style="background: var(--surface-2)">{{ version.snapshot.instructions }}</pre></details>
          </div>
          <button class="btn shrink-0" @click="rollback(version.version)">Restaurer</button>
        </div>
      </div>
    </template>

    <RunDetail :run-id="runId" @close="runId = null" @changed="load" />
  </div>
</template>
