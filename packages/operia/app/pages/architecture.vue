<script setup lang="ts">
import { Bot, Brain, Plug, ShieldCheck, Sparkles, Zap } from 'lucide-vue-next'

// Architecture du business : orchestrateur → départements → agents → skills,
// et autour les piliers transverses (mémoire, connecteurs, hooks, gouvernance).
const { api, currentId } = useApp()
const { t } = useI18n()
const data = ref<any>(null)
const focus = ref<string | null>(null)
const tabs = computed(() => [
  { id: 'agents', label: t('agents.tabs.agents'), count: data.value?.agents.length },
  { id: 'skills', label: t('agents.tabs.skills'), count: data.value?.skills.length },
  { id: 'chart', label: t('agents.tabs.chart') },
])
function openTab(id: string) {
  if (id !== 'chart') navigateTo(id === 'skills' ? '/agents?tab=skills' : '/agents')
}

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
const departments = computed(() => Object.keys(data.value?.departments ?? {})
  .filter(id => id !== 'orchestrator')
  .map(id => ({ id, agents: data.value.agents.filter((a: any) => a.department === id) })))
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
    <PageHeader :title="t('nav.agents')" :subtitle="t('architecture.subtitle')" />
    <Tabs model-value="chart" :tabs="tabs" @update:model-value="openTab" />

    <!-- Orchestrateur -->
    <div class="flex flex-col items-center">
      <NuxtLink to="/agents/orchestrator" class="card w-full max-w-md border-t-4 border-t-brand-600 p-4 text-center transition hover:shadow-lg">
        <div class="mx-auto mb-2 flex size-9 items-center justify-center rounded-xl bg-brand-600 text-white"><Sparkles class="size-5" /></div>
        <p class="text-sm font-semibold">{{ orchestrator?.name ?? t('assist.orchestrator') }}</p>
        <p class="muted text-xs">{{ t('departments.orchestrator.focus') }}</p>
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
          <h2 class="text-sm font-semibold">{{ departmentLabel(department.id) }}</h2>
          <p class="muted mb-3 text-[11px] leading-snug">{{ t(`departments.${department.id}.focus`) }}</p>
          <p v-if="!department.agents.length" class="muted rounded-lg border border-dashed px-2 py-3 text-center text-[11px]" style="border-color: var(--border)">
            {{ t('architecture.noAgent') }}<br><NuxtLink to="/agents" class="underline">{{ t('architecture.addAgent') }}</NuxtLink>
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
            <p class="muted mt-0.5 truncate text-[11px]">{{ data.models[agent.slug]?.label }}<span v-if="!agent.enabled"> · {{ t('architecture.disabled') }}</span></p>
            <div class="mt-1.5 flex flex-wrap gap-1">
              <span v-for="skill in agent.skills" :key="skill" class="rounded px-1.5 py-0.5 text-[10px]" style="background: var(--surface)">{{ skillLabel(skill) }}</span>
            </div>
          </NuxtLink>
        </div>
      </section>
    </div>

    <!-- Piliers transverses -->
    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><Sparkles class="size-4 text-brand-500" /> {{ t('architecture.skills') }} <span class="badge">{{ data.skills.length }}</span></h2>
        <p class="muted mb-3 text-xs">{{ t('architecture.skillsHint') }}</p>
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
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><Plug class="size-4 text-brand-500" /> {{ t('nav.connectors') }}</h2>
        <p class="muted mb-3 text-xs">{{ t('architecture.connectorsHint') }}</p>
        <div v-for="[category, list] in connectorGroups" :key="category" class="mb-2 flex flex-wrap items-center gap-1.5">
          <span class="muted w-28 shrink-0 text-[11px]">{{ connectorCategoryLabel(category) }}</span>
          <NuxtLink v-for="connector in list" :key="connector.slug" to="/connectors" class="rounded-lg border px-2 py-0.5 text-xs" :class="connector.enabled ? 'border-emerald-500/50 bg-emerald-500/10' : 'opacity-60'" style="border-color: var(--border)">
            {{ connector.name }}
          </NuxtLink>
        </div>
      </section>

      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><Zap class="size-4 text-brand-500" /> {{ t('architecture.hooks') }} <span class="badge">{{ t('architecture.activeCount', { n: data.hooks.filter((h: any) => h.enabled).length }) }}</span></h2>
        <p class="muted mb-3 text-xs">{{ t('architecture.hooksHint') }}</p>
        <NuxtLink v-for="hook in data.hooks" :key="hook.id" to="/automation" class="flex items-center gap-2 py-1 text-xs" :class="hook.enabled ? '' : 'opacity-50'">
          <span class="badge shrink-0">{{ hookEventLabel(hook.event) }}</span>
          <span class="muted rtl:rotate-180">→</span>
          <span class="truncate">{{ hookActionLabel(hook.action) }}</span>
          <span class="muted ms-auto shrink-0">{{ hook.runs }}×</span>
        </NuxtLink>
      </section>

      <section class="card p-4">
        <h2 class="mb-1 flex items-center gap-2 text-sm font-semibold"><ShieldCheck class="size-4 text-brand-500" /> {{ t('architecture.governance') }}</h2>
        <p class="muted mb-3 text-xs">{{ t('architecture.governanceHint') }}</p>
        <NuxtLink to="/memory" class="mb-2 flex items-center gap-2 rounded-lg border p-2.5 text-sm transition hover:border-brand-400" style="border-color: var(--border)">
          <Brain class="size-4 shrink-0" /> {{ t('architecture.memoryLink') }}
        </NuxtLink>
        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div v-for="level in ['read', 'prepare', 'execute']" :key="level" class="rounded-lg p-2" style="background: var(--surface-2)">
            <p class="font-semibold">{{ levelLabel(level) }}</p>
            <p class="muted">{{ t('architecture.agentCount', { n: data.agents.filter((a: any) => a.permission === level).length }) }}</p>
          </div>
        </div>
        <NuxtLink to="/approvals" class="muted mt-2 block text-xs hover:underline">{{ t('architecture.approvalsLink') }}</NuxtLink>
      </section>
    </div>
  </div>
  <PageSkeleton v-else />
</template>
