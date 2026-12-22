<script setup lang="ts">
// Documentation vivante : les guides, puis la référence générée à partir de ce
// qui est réellement installé pour ce business (agents, skills, hooks, connecteurs).
const { api, currentId } = useApp()
const { t, locale } = useI18n()
const route = useRoute()

const data = ref<any>(null)
const current = ref('guide:0')

async function load() {
  if (!currentId.value) return
  data.value = await api('/docs')
  // Lien direct vers un guide : /docs?guide=<identifiant> (ex. les nouveautés après une mise à jour).
  const index = data.value.guides.findIndex((g: any) => g.slug === route.query.guide)
  if (index >= 0) current.value = `guide:${index}`
}
onMounted(load)
// Les guides sont servis dans la langue de l'interface.
watch([currentId, locale], load)

const nav = computed(() => {
  if (!data.value) return []
  return [
    { label: t('docs.guides'), items: data.value.guides.map((g: any, i: number) => ({ id: `guide:${i}`, label: g.title })) },
    { label: t('docs.reference'), items: [
      { id: 'ref:agents', label: t('docs.refs.agents', { n: data.value.agents.length }) },
      { id: 'ref:skills', label: t('docs.refs.skills', { n: data.value.skills.length }) },
      { id: 'ref:workflows', label: t('docs.refs.workflows', { n: data.value.workflows.length }) },
      { id: 'ref:hooks', label: t('docs.refs.hooks', { n: data.value.hooks.length }) },
      { id: 'ref:connectors', label: t('docs.refs.connectors', { n: data.value.connectors.length }) },
      { id: 'ref:tools', label: t('docs.refs.tools', { n: data.value.tools.length }) },
    ] },
  ]
})
const guide = computed(() => (current.value.startsWith('guide:') ? data.value?.guides[Number(current.value.split(':')[1])] : null))
</script>

<template>
  <div v-if="data">
    <PageHeader :title="t('nav.docs')" :subtitle="t('docs.subtitle')" />
    <div class="grid gap-6 lg:grid-cols-4">
      <nav>
        <div v-for="group in nav" :key="group.label" class="mb-4">
          <p class="muted px-3 pb-1 text-[11px] font-semibold tracking-wide uppercase">{{ group.label }}</p>
          <button v-for="item in group.items" :key="item.id" class="block w-full rounded-lg px-3 py-1.5 text-start text-sm" :class="current === item.id ? 'bg-brand-500/10 font-medium' : 'hover:bg-[var(--surface-2)]'" @click="current = item.id">{{ item.label }}</button>
        </div>
      </nav>

      <div class="min-w-0 lg:col-span-3">
        <article v-if="guide" class="card p-6"><Md :source="guide.content" /></article>

        <div v-else-if="current === 'ref:agents'" class="space-y-3">
          <details v-for="agent in data.agents" :key="agent.slug" class="card p-4">
            <summary class="cursor-pointer">
              <span class="text-sm font-semibold">{{ agent.name }}</span>
              <span class="muted ms-2 text-xs">{{ departmentLabel(agent.department) }} · {{ tierLabel(agent.modelTier) }} · {{ levelLabel(agent.permission) }} · v{{ agent.version }}{{ agent.enabled ? '' : ` · ${t('architecture.disabled')}` }}</span>
              <span class="muted mt-1 block text-sm">{{ agent.mission }}</span>
            </summary>
            <div class="mt-3 space-y-3 text-sm">
              <p><strong>{{ t('docs.skills') }}</strong> {{ agent.skills.join(', ') || '—' }}</p>
              <p><strong>{{ t('docs.tools') }}</strong> {{ agent.tools.join(', ') || '—' }}</p>
              <div v-if="agent.criteria.length"><strong>{{ t('docs.criteria') }}</strong><ul class="mt-1 list-disc ps-5"><li v-for="c in agent.criteria" :key="c">{{ c }}</li></ul></div>
              <div class="rounded-lg p-4" style="background: var(--surface-2)"><Md :source="agent.instructions" dir="auto" /></div>
            </div>
          </details>
        </div>

        <div v-else-if="current === 'ref:skills'" class="space-y-3">
          <details v-for="skill in data.skills" :key="skill.slug" class="card p-4">
            <summary class="cursor-pointer">
              <span class="text-sm font-semibold">{{ skill.name }}</span>
              <span class="muted ms-2 font-mono text-xs">{{ skill.slug }} · {{ skill.category }} · v{{ skill.version }}</span>
              <span class="muted mt-1 block text-sm">{{ skill.description }}</span>
            </summary>
            <div class="mt-3 rounded-lg p-4" style="background: var(--surface-2)"><Md :source="skill.content" dir="auto" /></div>
          </details>
        </div>

        <div v-else-if="current === 'ref:workflows'" class="space-y-3">
          <div v-for="workflow in data.workflows" :key="workflow.id" class="card p-4">
            <p class="text-sm font-semibold">{{ workflow.title.replace(/\s*:?\s*\{\{.*?\}\}/g, '') }} <span class="muted ms-1 font-mono text-xs font-normal">{{ workflow.id }}</span></p>
            <p class="muted text-sm">{{ workflow.description }}</p>
            <ol class="mt-2 list-decimal space-y-1 ps-5 text-sm">
              <li v-for="step in workflow.steps" :key="step.title">{{ step.title.replace(/\{\{.*?\}\}/g, '…') }} <span class="muted">— {{ step.agent }}{{ step.skill ? ` · ${step.skill}` : '' }}. {{ step.why }}</span></li>
            </ol>
          </div>
        </div>

        <div v-else-if="current === 'ref:hooks'" class="card">
          <div v-for="hook in data.hooks" :key="hook.name" class="px-4 py-3 not-first:row-sep">
            <p class="text-sm font-semibold">{{ hook.name }} <StatusBadge :label="hook.enabled ? t('status.enabled') : t('status.inactive')" :tone="hook.enabled ? 'green' : 'gray'" /></p>
            <p class="muted text-sm">{{ hook.description }}</p>
            <p class="muted mt-1 text-xs">{{ t('docs.hookLine', { event: hookEventLabel(hook.event), action: hookActionLabel(hook.action), n: hook.runs }) }}</p>
          </div>
        </div>

        <div v-else-if="current === 'ref:connectors'" class="card">
          <div v-for="connector in data.connectors" :key="connector.name" class="px-4 py-3 not-first:row-sep">
            <p class="text-sm font-semibold">{{ connector.name }} <span class="badge">{{ connectorCategoryLabel(connector.category) }}</span> <StatusBadge :label="connector.enabled ? t('status.enabled') : t('status.inactive')" :tone="connector.enabled ? 'green' : 'gray'" /></p>
            <p class="muted text-sm">{{ connector.description }}</p>
            <p v-if="connector.tools.length" class="muted mt-1 text-xs">{{ t('docs.tools') }} {{ connector.tools.map((tool: any) => `${tool.name} (${tool.level === 'read' ? levelLabel('read') : t('docs.approval')})`).join(', ') }}</p>
          </div>
        </div>

        <div v-else class="card">
          <div v-for="tool in data.tools" :key="tool.name" class="px-4 py-3 not-first:row-sep">
            <p class="text-sm font-semibold">{{ toolLabel(tool.name, tool.label) }} <span class="muted ms-1 font-mono text-xs font-normal">{{ tool.name }}</span> <span class="badge">{{ levelLabel(tool.level) }}</span></p>
            <p class="muted text-sm">{{ t(`tools.${tool.name}.description`) }}</p>
          </div>
        </div>
      </div>
    </div>
  </div>
  <PageSkeleton v-else />
</template>
