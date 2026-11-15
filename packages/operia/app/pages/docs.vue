<script setup lang="ts">
// Documentation vivante : les guides, puis la référence générée à partir de ce
// qui est réellement installé pour ce business (agents, skills, hooks, connecteurs).
const { api, currentId } = useApp()

const data = ref<any>(null)
const current = ref('guide:0')

async function load() {
  if (!currentId.value) return
  data.value = await api('/docs')
}
onMounted(load)
watch(currentId, load)

const nav = computed(() => {
  if (!data.value) return []
  return [
    { label: 'Guides', items: data.value.guides.map((g: any, i: number) => ({ id: `guide:${i}`, label: g.title })) },
    { label: 'Référence', items: [
      { id: 'ref:agents', label: `Agents (${data.value.agents.length})` },
      { id: 'ref:skills', label: `Skills (${data.value.skills.length})` },
      { id: 'ref:workflows', label: `Workflows (${data.value.workflows.length})` },
      { id: 'ref:hooks', label: `Hooks (${data.value.hooks.length})` },
      { id: 'ref:connectors', label: `Connecteurs (${data.value.connectors.length})` },
      { id: 'ref:tools', label: `Outils des agents (${data.value.tools.length})` },
    ] },
  ]
})
const guide = computed(() => (current.value.startsWith('guide:') ? data.value?.guides[Number(current.value.split(':')[1])] : null))
const levelLabel = (id: string) => data.value.levels[id]?.label ?? id
</script>

<template>
  <div v-if="data">
    <PageHeader title="Documentation" subtitle="Comment fonctionne l'outil, et l'état exact de ce qui est installé pour ce business. La référence se met à jour seule quand vous modifiez un agent, un skill ou un hook." />
    <div class="grid gap-6 lg:grid-cols-4">
      <nav>
        <div v-for="group in nav" :key="group.label" class="mb-4">
          <p class="muted px-3 pb-1 text-[11px] font-semibold tracking-wide uppercase">{{ group.label }}</p>
          <button v-for="item in group.items" :key="item.id" class="block w-full rounded-lg px-3 py-1.5 text-left text-sm" :class="current === item.id ? 'bg-brand-500/10 font-medium' : 'hover:bg-[var(--surface-2)]'" @click="current = item.id">{{ item.label }}</button>
        </div>
      </nav>

      <div class="min-w-0 lg:col-span-3">
        <article v-if="guide" class="card p-6"><Md :source="guide.content" /></article>

        <div v-else-if="current === 'ref:agents'" class="space-y-3">
          <details v-for="agent in data.agents" :key="agent.slug" class="card p-4">
            <summary class="cursor-pointer">
              <span class="text-sm font-semibold">{{ agent.name }}</span>
              <span class="muted ml-2 text-xs">{{ agent.department }} · {{ data.tiers[agent.modelTier]?.label }} · {{ levelLabel(agent.permission) }} · v{{ agent.version }}{{ agent.enabled ? '' : ' · désactivé' }}</span>
              <span class="muted mt-1 block text-sm">{{ agent.mission }}</span>
            </summary>
            <div class="mt-3 space-y-3 text-sm">
              <p><strong>Skills :</strong> {{ agent.skills.join(', ') || '—' }}</p>
              <p><strong>Outils :</strong> {{ agent.tools.join(', ') || '—' }}</p>
              <div v-if="agent.criteria.length"><strong>Critères de performance :</strong><ul class="mt-1 list-disc pl-5"><li v-for="c in agent.criteria" :key="c">{{ c }}</li></ul></div>
              <div class="rounded-lg p-4" style="background: var(--surface-2)"><Md :source="agent.instructions" /></div>
            </div>
          </details>
        </div>

        <div v-else-if="current === 'ref:skills'" class="space-y-3">
          <details v-for="skill in data.skills" :key="skill.slug" class="card p-4">
            <summary class="cursor-pointer">
              <span class="text-sm font-semibold">{{ skill.name }}</span>
              <span class="muted ml-2 font-mono text-xs">{{ skill.slug }} · {{ skill.category }} · v{{ skill.version }}</span>
              <span class="muted mt-1 block text-sm">{{ skill.description }}</span>
            </summary>
            <div class="mt-3 rounded-lg p-4" style="background: var(--surface-2)"><Md :source="skill.content" /></div>
          </details>
        </div>

        <div v-else-if="current === 'ref:workflows'" class="space-y-3">
          <div v-for="workflow in data.workflows" :key="workflow.id" class="card p-4">
            <p class="text-sm font-semibold">{{ workflow.title.replace(/\s*:?\s*\{\{.*?\}\}/g, '') }} <span class="muted ml-1 font-mono text-xs font-normal">{{ workflow.id }}</span></p>
            <p class="muted text-sm">{{ workflow.description }}</p>
            <ol class="mt-2 list-decimal space-y-1 pl-5 text-sm">
              <li v-for="step in workflow.steps" :key="step.title">{{ step.title.replace(/\{\{.*?\}\}/g, '…') }} <span class="muted">— {{ step.agent }}{{ step.skill ? ` · ${step.skill}` : '' }}. {{ step.why }}</span></li>
            </ol>
          </div>
        </div>

        <div v-else-if="current === 'ref:hooks'" class="card">
          <div v-for="hook in data.hooks" :key="hook.name" class="px-4 py-3 not-first:row-sep">
            <p class="text-sm font-semibold">{{ hook.name }} <StatusBadge :label="hook.enabled ? 'Actif' : 'Inactif'" :tone="hook.enabled ? 'green' : 'gray'" /></p>
            <p class="muted text-sm">{{ hook.description }}</p>
            <p class="muted mt-1 text-xs">Événement : {{ hook.event }} → Action : {{ hook.action }} · {{ hook.runs }} déclenchement(s)</p>
          </div>
        </div>

        <div v-else-if="current === 'ref:connectors'" class="card">
          <div v-for="connector in data.connectors" :key="connector.name" class="px-4 py-3 not-first:row-sep">
            <p class="text-sm font-semibold">{{ connector.name }} <span class="badge">{{ connector.category }}</span> <StatusBadge :label="connector.enabled ? 'Actif' : 'Inactif'" :tone="connector.enabled ? 'green' : 'gray'" /></p>
            <p class="muted text-sm">{{ connector.description }}</p>
            <p v-if="connector.tools.length" class="muted mt-1 text-xs">Outils : {{ connector.tools.map((t: any) => `${t.name} (${t.level === 'read' ? 'lecture' : 'validation'})`).join(', ') }}</p>
          </div>
        </div>

        <div v-else class="card">
          <div v-for="tool in data.tools" :key="tool.name" class="px-4 py-3 not-first:row-sep">
            <p class="text-sm font-semibold">{{ tool.label }} <span class="muted ml-1 font-mono text-xs font-normal">{{ tool.name }}</span> <span class="badge">{{ levelLabel(tool.level) }}</span></p>
            <p class="muted text-sm">{{ tool.description }}</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
