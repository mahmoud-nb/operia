<script setup lang="ts">
import { ArrowLeft, History, Sparkles, Trash2 } from 'lucide-vue-next'

// Fiche d'un agent : mission, instructions, modèle, skills, outils, permissions,
// tâches, statistiques, historique d'exécution et versions.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()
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
  { id: 'config', label: t('agent.tabs.config') },
  { id: 'history', label: t('agent.tabs.history'), count: data.value?.runs.length },
  { id: 'tasks', label: t('agent.tabs.tasks'), count: data.value?.tasks.length },
  { id: 'versions', label: t('agent.tabs.versions'), count: data.value?.versions.length },
])
const dirty = computed(() => form.value && JSON.stringify(form.value) !== JSON.stringify(snapshot(data.value.agent)))
const modelOptions = computed(() => providers.value.filter(p => p.enabled && (p.hasKey || p.keyless)).flatMap(p => p.models.map((m: any) => ({ value: `${p.id}:${m.id}`, label: `${p.name} — ${m.label}` }))))
const toolGroups = computed(() => {
  const groups = new Map<string, any[]>()
  for (const tool of meta.value?.tools ?? []) groups.set(tool.group, [...(groups.get(tool.group) ?? []), tool])
  return [...groups.entries()]
})
const TIERS = ['reasoning', 'balanced', 'fast']
const LEVELS = ['read', 'prepare', 'execute']
const rate = (value?: number | null) => (value == null ? '—' : formatNumber(value))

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
    await api(`/agents/${slug.value}`, { method: 'PATCH', body: { ...form.value, reason: t('agent.saveReason') } })
    toast(t('agent.saved'), 'success')
    await load()
  }
  finally {
    saving.value = false
  }
}

async function rollback(version: number) {
  await api(`/agents/${slug.value}/rollback`, { method: 'POST', body: { version } })
  toast(t('agent.rolledBack', { version }), 'success')
  await load()
}

async function improve() {
  improving.value = true
  try {
    await api(`/agents/${slug.value}/improve`, { method: 'POST' })
    toast(t('advisor.revisionProposed'), 'success')
    navigateTo('/approvals')
  }
  finally {
    improving.value = false
  }
}

async function remove() {
  if (!(await confirm({ title: t('agent.confirmDelete', { name: data.value.agent.name }), text: t('confirms.agent.text'), label: t('confirms.agent.label'), danger: true }))) return
  await api(`/agents/${slug.value}`, { method: 'DELETE' })
  navigateTo('/agents')
}

onMounted(load)
watch([currentId, slug], load)
</script>

<template>
  <div v-if="data && form">
    <NuxtLink to="/agents" class="muted mb-3 inline-flex items-center gap-1 text-sm hover:underline"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('nav.agents') }}</NuxtLink>
    <PageHeader :title="data.agent.name" :subtitle="data.agent.mission">
      <StatusBadge :label="data.agent.enabled ? t('status.enabled') : t('architecture.disabled')" :tone="data.agent.enabled ? 'green' : 'gray'" />
      <span class="badge">{{ departmentLabel(data.agent.department) }}</span>
      <span class="badge">{{ t('agent.version', { n: data.agent.version }) }}</span>
      <span class="badge">{{ t('agents.origin', { origin: originLabel(data.agent.origin) }) }}</span>
    </PageHeader>
    <ReadOnlyNotice role="manager" />

    <div class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div class="card p-3"><p class="muted text-xs">{{ t('agent.stats.runs') }}</p><p class="text-lg font-semibold">{{ data.stats?.runs ?? 0 }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('agent.stats.success') }}</p><p class="text-lg font-semibold">{{ data.stats?.runs ? `${Math.round((1 - data.stats.failed / data.stats.runs) * 100)} %` : '—' }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('agent.stats.rating') }}</p><p class="text-lg font-semibold">{{ rate(data.stats?.rating) }} · {{ rate(data.stats?.autoScore) }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('agent.stats.duration') }}</p><p class="text-lg font-semibold">{{ data.stats?.runs ? formatDuration(data.stats.avgMs) : '—' }}</p></div>
      <div class="card p-3"><p class="muted text-xs">{{ t('agent.stats.cost') }}</p><p class="text-lg font-semibold">{{ formatCost(data.stats?.cost) }}</p></div>
    </div>

    <!-- Résultats réels des publications et emails préparés par l'agent -->
    <div v-if="data.outcomes" class="card mb-5 space-y-1 px-4 py-3 text-sm">
      <p class="font-semibold">{{ t('agent.results.title') }}</p>
      <p v-if="data.outcomes.publications.measured">
        {{ data.outcomes.publications.rated ? t('agent.results.posts', { n: data.outcomes.publications.measured, avg: formatNumber(data.outcomes.publications.avgInteractions) }) : t('agent.results.postsOnly', { n: data.outcomes.publications.measured }) }}<template v-if="data.outcomes.publications.leads"> · {{ t('agent.results.leads', { n: data.outcomes.publications.leads }) }}</template>
      </p>
      <p v-if="data.outcomes.publications.best" class="muted text-xs" dir="auto">{{ data.outcomes.publications.best.leads ? t('agent.results.bestLeads', { title: data.outcomes.publications.best.title, n: data.outcomes.publications.best.leads }) : t('agent.results.best', { title: data.outcomes.publications.best.title, n: data.outcomes.publications.best.interactions }) }}</p>
      <p v-if="data.outcomes.emails.measured">
        {{ t('agent.results.emails', { n: data.outcomes.emails.measured, rate: Math.round(data.outcomes.emails.replyRate * 100) }) }}<template v-if="data.outcomes.emails.meetings"> · {{ t('agent.results.meetings', { n: data.outcomes.emails.meetings }) }}</template>
      </p>
      <p v-if="data.outcomes.pages?.measured">
        {{ t('agent.results.pages', { n: data.outcomes.pages.measured, clicks: data.outcomes.pages.clicks ?? '—', impressions: data.outcomes.pages.impressions ?? '—' }) }}<template v-if="data.outcomes.pages.avgPosition"> · {{ t('agent.results.position', { n: formatNumber(data.outcomes.pages.avgPosition) }) }}</template>
      </p>
      <NuxtLink to="/approvals?tab=results" class="muted inline-block text-xs hover:underline">{{ t('agent.results.link') }}</NuxtLink>
    </div>

    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'config'">
      <div class="grid gap-5 lg:grid-cols-3">
        <div class="space-y-4 lg:col-span-2">
          <div class="card space-y-3 p-4">
            <div class="grid gap-3 sm:grid-cols-2">
              <div><label class="label" for="agent-name">{{ t('agents.fields.name') }}</label><input id="agent-name" v-model="form.name" class="input"></div>
              <div><label class="label" for="agent-role">{{ t('agent.fields.role') }}</label><input id="agent-role" v-model="form.role" class="input"></div>
            </div>
            <div><label class="label" for="agent-mission">{{ t('agent.fields.mission') }}</label><textarea id="agent-mission" v-model="form.mission" class="input" rows="2" dir="auto" /></div>
            <div>
              <label class="label" for="agent-instructions">{{ t('agents.fields.instructions') }}</label>
              <textarea id="agent-instructions" v-model="form.instructions" class="input font-mono text-[13px] leading-relaxed" rows="18" dir="auto" />
            </div>
            <div>
              <label class="label" for="agent-criteria">{{ t('agent.fields.criteria') }}</label>
              <textarea id="agent-criteria" :value="form.criteria.join('\n')" class="input" rows="4" dir="auto" @input="form.criteria = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" />
            </div>
          </div>
        </div>

        <div class="space-y-4">
          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">{{ t('agent.model.title') }}</h3>
            <label class="label" for="agent-tier">{{ t('agent.model.tier') }}</label>
            <select id="agent-tier" v-model="form.modelTier" class="input">
              <option v-for="tier in TIERS" :key="tier" :value="tier">{{ tierLabel(tier) }} — {{ t(`tiers.${tier}.use`) }}</option>
            </select>
            <label class="label mt-3" for="agent-model">{{ t('agent.model.override') }}</label>
            <select id="agent-model" v-model="form.model" class="input">
              <option value="">{{ t('agent.model.auto') }}</option>
              <option v-for="option in modelOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <div class="mt-3 rounded-lg p-2.5 text-xs" style="background: var(--surface-2)">
              <p><strong>{{ t('agent.model.used') }}</strong> {{ data.model?.label }}</p>
              <p class="muted mt-0.5">{{ data.model?.reason }}</p>
            </div>
          </div>

          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">{{ t('agent.permissions') }}</h3>
            <label v-for="level in LEVELS" :key="level" class="mb-2 flex cursor-pointer items-start gap-2 text-sm">
              <input v-model="form.permission" type="radio" :value="level" class="mt-1">
              <span><strong>{{ levelLabel(level) }}</strong><span class="muted block text-xs">{{ t(`levels.${level}.description`) }}</span></span>
            </label>
          </div>

          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">{{ t('architecture.skills') }}</h3>
            <label v-for="skill in meta.skills" :key="skill.slug" class="flex cursor-pointer items-start gap-2 py-1 text-sm" :title="skill.description">
              <input type="checkbox" :checked="form.skills.includes(skill.slug)" class="mt-1" @change="toggleIn(form.skills, skill.slug)">
              <span>{{ skill.name }}</span>
            </label>
          </div>

          <div class="card p-4">
            <h3 class="mb-2 text-sm font-semibold">{{ t('agent.tools') }}</h3>
            <div v-for="[group, tools] in toolGroups" :key="group" class="mb-2">
              <p class="label">{{ t(`toolGroups.${group}`) }}</p>
              <label v-for="tool in tools" :key="tool.name" class="flex cursor-pointer items-start gap-2 py-0.5 text-sm" :title="t(`tools.${tool.name}.description`)">
                <input type="checkbox" :checked="form.tools.includes(tool.name)" class="mt-1" @change="toggleIn(form.tools, tool.name)">
                <span>{{ toolLabel(tool.name, tool.label) }} <span class="muted text-xs">· {{ levelLabel(tool.level) }}</span></span>
              </label>
            </div>
            <template v-if="meta.connectors.length">
              <p class="label mt-3">{{ t('agent.mcpConnectors') }}</p>
              <label v-for="connector in meta.connectors" :key="connector.slug" class="flex cursor-pointer items-start gap-2 py-0.5 text-sm">
                <input type="checkbox" :checked="form.connectors.includes(connector.slug)" class="mt-1" @change="toggleIn(form.connectors, connector.slug)">
                <span>{{ connector.name }} <span class="muted text-xs">· {{ t('agent.toolCount', { n: connector.tools.length }) }}</span></span>
              </label>
            </template>
            <p v-else class="muted mt-2 text-xs">{{ t('agent.noConnector') }} <NuxtLink to="/connectors" class="underline">{{ t('agent.configureConnector') }}</NuxtLink></p>
          </div>
        </div>
      </div>

      <div class="mt-5 flex sm:sticky sm:bottom-0 flex-wrap items-center gap-2 border-t py-3" style="background: var(--bg); border-color: var(--border)">
        <button v-if="slug !== 'orchestrator'" v-show="can('manager')" class="btn btn-ghost text-red-500" @click="remove"><Trash2 class="size-4" /> {{ t('actions.delete') }}</button>
        <button v-if="can('manager')" class="btn" :disabled="improving" :title="t('agent.improveHint')" @click="improve">
          <Sparkles class="size-4" /> {{ improving ? t('agent.improving') : t('agent.improve') }}
        </button>
        <span class="flex-1" />
        <button v-if="can('manager')" class="btn" :disabled="!dirty" @click="form = snapshot(data.agent)">{{ t('agent.discard') }}</button>
        <button v-if="can('manager')" class="btn btn-primary" :disabled="!dirty || saving" @click="save">{{ t('agent.saveVersion') }}</button>
      </div>
    </template>

    <template v-else-if="tab === 'history'">
      <EmptyState v-if="!data.runs.length" :title="t('activity.noRun')" :text="t('agent.noRunText')" />
      <div v-else class="card">
        <button v-for="run in data.runs" :key="run.id" class="flex w-full items-start gap-3 px-4 py-3 text-start not-first:row-sep hover:bg-[var(--surface-2)]" @click="runId = run.id">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ purposeLabel(run.purpose) }}<span v-if="run.skillSlug" class="muted font-normal"> · {{ skillLabel(run.skillSlug) }}</span></p>
            <p class="muted truncate text-xs">{{ run.input }}</p>
            <p v-if="run.rationale" class="mt-1 line-clamp-2 text-xs"><span class="muted">{{ t('agent.why') }}</span> {{ run.rationale }}</p>
            <p v-if="run.error" class="text-xs text-red-500">{{ run.error }}</p>
          </div>
          <div class="shrink-0 text-end text-xs">
            <StatusBadge :status="run.status" />
            <p class="muted mt-1">{{ run.model }} · {{ formatCost(run.cost) }}</p>
            <p class="muted">{{ formatDate(run.startedAt) }}</p>
            <p v-if="run.rating || run.autoScore" class="text-amber-500">★ {{ run.rating ?? run.autoScore }}/5</p>
          </div>
        </button>
      </div>
    </template>

    <template v-else-if="tab === 'tasks'">
      <EmptyState v-if="!data.tasks.length" :title="t('agent.noTask')" :text="t('agent.noTaskText')" />
      <div v-else class="card">
        <div v-for="task in data.tasks" :key="task.id" class="flex items-center gap-3 px-4 py-2.5 not-first:row-sep">
          <span class="min-w-0 flex-1 truncate text-sm">{{ task.title }}</span>
          <span class="muted text-xs">{{ timeAgo(task.updatedAt) }}</span>
          <StatusBadge :status="task.status" />
        </div>
      </div>
    </template>

    <template v-else>
      <p class="muted mb-3 text-sm">{{ t('agent.versionsHint') }}</p>
      <EmptyState v-if="!data.versions.length" :title="t('agent.initialVersion')" :text="t('agent.initialVersionText')" />
      <div v-else class="card">
        <div v-for="version in data.versions" :key="version.id" class="flex items-start gap-3 px-4 py-3 not-first:row-sep">
          <History class="muted mt-0.5 size-4 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ t('agent.version', { n: version.version }) }} <span class="muted font-normal">· {{ t('agent.replacedOn', { date: formatDate(version.createdAt) }) }}</span></p>
            <p class="muted text-xs">{{ t('agent.changeReason', { reason: version.reason }) }}</p>
            <details class="mt-1"><summary class="cursor-pointer text-xs underline">{{ t('agent.seeInstructions') }}</summary><pre class="mt-1 overflow-x-auto rounded-lg p-3 text-xs whitespace-pre-wrap" dir="auto" style="background: var(--surface-2)">{{ version.snapshot.instructions }}</pre></details>
          </div>
          <button v-if="can('manager')" class="btn shrink-0" @click="rollback(version.version)">{{ t('agent.restore') }}</button>
        </div>
      </div>
    </template>

    <RunDetail :run-id="runId" @close="runId = null" @changed="load" />
  </div>
  <PageSkeleton v-else />
</template>
