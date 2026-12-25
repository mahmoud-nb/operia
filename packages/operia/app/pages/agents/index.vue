<script setup lang="ts">
import { Bot, Plus, Sparkles } from 'lucide-vue-next'

// L'équipe d'agents par département, leurs modèles, leurs compétences.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const route = useRoute()

const data = ref<any>(null)
const tab = ref(route.query.skill || route.query.tab === 'skills' ? 'skills' : 'agents')
const skill = ref<any>(null)
const skillDraft = ref({ name: '', description: '', content: '' })
const creating = ref<any>(null)
const newSkill = ref<any>(null)

const tabs = computed(() => [
  { id: 'agents', label: t('agents.tabs.agents'), count: data.value?.agents.length },
  { id: 'skills', label: t('agents.tabs.skills'), count: data.value?.skills.length },
  { id: 'chart', label: t('agents.tabs.chart') },
])
// L'organigramme a sa propre page, sous les mêmes onglets.
watch(() => route.query.tab, (value) => {
  if (value === 'skills') tab.value = 'skills'
})
const openTab = (id: string) => (id === 'chart' ? navigateTo('/architecture') : (tab.value = id))
const departments = computed(() => Object.keys(data.value?.departments ?? {})
  .map(id => ({ id, agents: data.value.agents.filter((a: any) => a.department === id) }))
  .filter(d => d.agents.length))
const departmentIds = computed(() => Object.keys(data.value?.departments ?? {}).filter(id => id !== 'orchestrator'))
const usedBy = (slug: string) => data.value.agents.filter((a: any) => a.skills.includes(slug))

async function load() {
  if (!currentId.value) return
  data.value = await api('/agents')
  if (route.query.skill && !skill.value) openSkill(String(route.query.skill))
}

async function toggle(agent: any) {
  await api(`/agents/${agent.slug}`, { method: 'PATCH', body: { enabled: !agent.enabled } })
  await load()
}

async function install(slug: string) {
  await api('/agents', { method: 'POST', body: { fromCatalog: slug } })
  toast(t('agents.installed'), 'success')
  await load()
}

async function createAgent() {
  const agent = await api('/agents', { method: 'POST', body: creating.value })
  creating.value = null
  navigateTo(`/agents/${agent.slug}`)
}

async function openSkill(slug: string) {
  const result = await api(`/skills/${slug}`)
  skill.value = result
  skillDraft.value = { name: result.skill.name, description: result.skill.description, content: result.skill.content }
}

async function saveSkill() {
  await api(`/skills/${skill.value.skill.slug}`, { method: 'PUT', body: skillDraft.value })
  toast(t('agents.skillSaved'), 'success')
  skill.value = null
  await load()
}

async function toggleSkill() {
  await api(`/skills/${skill.value.skill.slug}`, { method: 'PUT', body: { enabled: !skill.value.skill.enabled } })
  skill.value = null
  await load()
}

async function createSkill() {
  await api('/skills', { method: 'POST', body: newSkill.value })
  newSkill.value = null
  toast(t('agents.skillCreated'), 'success')
  await load()
}

onMounted(load)
watch(currentId, load)
useLive(['agent.', 'agents.', 'run.finished', 'provider.'], load, 800)
</script>

<template>
  <div v-if="data">
    <PageHeader :title="t('nav.agents')" :subtitle="t('agents.subtitle')">
      <button v-if="tab === 'agents'" v-show="can('manager')" class="btn btn-primary" @click="creating = { name: '', department: 'productivity', mission: '', instructions: '', modelTier: 'balanced' }"><Plus class="size-4" /> {{ t('agents.newAgent') }}</button>
      <button v-else v-show="can('manager')" class="btn btn-primary" @click="newSkill = { name: '', description: '', content: t('agents.skillTemplate') }"><Plus class="size-4" /> {{ t('agents.newSkill') }}</button>
    </PageHeader>
    <Tabs :model-value="tab" :tabs="tabs" @update:model-value="openTab" />

    <template v-if="tab === 'agents'">
      <section v-for="department in departments" :key="department.id" class="mb-6">
        <h2 class="text-sm font-semibold">{{ departmentLabel(department.id) }} <span class="muted font-normal">· {{ t(`departments.${department.id}.focus`) }}</span></h2>
        <div class="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div v-for="agent in department.agents" :key="agent.slug" class="card flex flex-col p-4" :class="agent.enabled ? '' : 'opacity-60'">
            <div class="flex items-start justify-between gap-2">
              <NuxtLink :to="`/agents/${agent.slug}`" class="min-w-0">
                <p class="flex items-center gap-2 text-sm font-semibold hover:underline"><component :is="agent.slug === 'orchestrator' ? Sparkles : Bot" class="size-4 shrink-0 text-brand-500" /> <span class="truncate">{{ agent.name }}</span></p>
                <p class="muted text-xs">{{ agent.role }} · v{{ agent.version }}</p>
              </NuxtLink>
              <label v-if="agent.slug !== 'orchestrator'" class="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs">
                <input :disabled="!can('manager')" type="checkbox" :checked="agent.enabled" @change="toggle(agent)"> {{ t('status.enabled') }}
              </label>
            </div>
            <p class="mt-2 line-clamp-3 flex-1 text-sm">{{ agent.mission }}</p>
            <div class="mt-3 flex flex-wrap gap-1">
              <span v-for="slug in agent.skills" :key="slug" class="badge">{{ skillLabel(slug) }}</span>
            </div>
            <div class="row-sep muted mt-3 flex items-center justify-between pt-2.5 text-xs">
              <span :title="data.models[agent.slug]?.reason">{{ data.models[agent.slug]?.label }} · {{ tierLabel(agent.modelTier) }}</span>
              <span v-if="data.stats[agent.slug]">{{ t('agents.runs', { n: data.stats[agent.slug].runs }) }}<template v-if="data.stats[agent.slug].rating ?? data.stats[agent.slug].autoScore"> · ★ {{ formatNumber(data.stats[agent.slug].rating ?? data.stats[agent.slug].autoScore) }}</template></span>
              <span v-else>{{ t('agents.neverUsed') }}</span>
            </div>
          </div>
        </div>
      </section>

      <section v-if="data.available.length" class="card p-4">
        <h2 class="text-sm font-semibold">{{ t('agents.available') }}</h2>
        <div v-for="agent in data.available" :key="agent.slug" class="row-sep mt-2 flex items-center gap-3 pt-2">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ agent.name }} <span class="badge">{{ departmentLabel(agent.department) }}</span></p>
            <p class="muted truncate text-xs">{{ agent.mission }}</p>
          </div>
          <button v-if="can('manager')" class="btn" @click="install(agent.slug)"><Plus class="size-4" /> {{ t('agents.install') }}</button>
        </div>
      </section>
    </template>

    <template v-else>
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="item in data.skills" :key="item.slug" class="card p-4 text-start transition hover:border-brand-400" :class="item.enabled ? '' : 'opacity-60'" @click="openSkill(item.slug)">
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-semibold">{{ item.name }}</p>
            <span class="badge">{{ item.category }}</span>
          </div>
          <p class="muted mt-1 line-clamp-2 text-sm">{{ item.description }}</p>
          <p class="muted mt-2 text-xs">{{ usedBy(item.slug).map((a: any) => a.name).join(', ') || t('agents.unassigned') }}</p>
        </button>
      </div>
    </template>

    <Modal :open="Boolean(skill)" size="xl" :title="`Skill · ${skill?.skill.slug}`" @close="skill = null">
      <div v-if="skill" class="space-y-3">
        <div class="flex flex-wrap gap-2 text-xs">
          <span class="badge">{{ t('agents.origin', { origin: originLabel(skill.skill.origin) }) }}</span>
          <span class="badge">v{{ skill.skill.version }}</span>
          <span class="badge">{{ t('agents.uses', { n: skill.uses }) }}</span>
          <span class="badge">{{ t('agents.usedBy', { agents: skill.usedBy.map((a: any) => a.name).join(', ') || t('agents.noAgent') }) }}</span>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label" for="skill-name">{{ t('agents.fields.name') }}</label><input id="skill-name" v-model="skillDraft.name" class="input"></div>
          <div><label class="label" for="skill-description">{{ t('agents.fields.skillDescription') }}</label><input id="skill-description" v-model="skillDraft.description" class="input"></div>
        </div>
        <div>
          <label class="label" for="skill-content">{{ t('agents.fields.skillContent') }}</label>
          <textarea id="skill-content" v-model="skillDraft.content" class="input font-mono text-[13px]" rows="18" dir="auto" />
        </div>
      </div>
      <template #footer>
        <button v-if="can('manager')" class="btn btn-ghost me-auto" @click="toggleSkill">{{ skill?.skill.enabled ? t('actions.disable') : t('actions.enable') }}</button>
        <button class="btn" @click="skill = null">{{ t('actions.cancel') }}</button>
        <button v-if="can('manager')" class="btn btn-primary" @click="saveSkill">{{ t('actions.save') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(newSkill)" size="lg" :title="t('agents.newSkill')" @close="newSkill = null">
      <div v-if="newSkill" class="space-y-3">
        <div><label class="label" for="new-skill-name">{{ t('agents.fields.name') }}</label><input id="new-skill-name" v-model="newSkill.name" class="input" :placeholder="t('agents.skillNamePlaceholder')"></div>
        <div><label class="label" for="new-skill-description">{{ t('agents.fields.description') }}</label><input id="new-skill-description" v-model="newSkill.description" class="input" :placeholder="t('agents.skillDescriptionPlaceholder')"></div>
        <div><label class="label" for="new-skill-content">{{ t('agents.fields.content') }}</label><textarea id="new-skill-content" v-model="newSkill.content" class="input font-mono text-[13px]" rows="12" dir="auto" /></div>
      </div>
      <template #footer>
        <button class="btn" @click="newSkill = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="createSkill">{{ t('actions.create') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(creating)" size="lg" :title="t('agents.newAgent')" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label" for="new-agent-name">{{ t('agents.fields.name') }}</label><input id="new-agent-name" v-model="creating.name" class="input" :placeholder="t('agents.agentNamePlaceholder')"></div>
          <div>
            <label class="label" for="new-agent-department">{{ t('agents.fields.department') }}</label>
            <select id="new-agent-department" v-model="creating.department" class="input">
              <option v-for="id in departmentIds" :key="id" :value="id">{{ departmentLabel(id) }}</option>
            </select>
          </div>
        </div>
        <div><label class="label" for="new-agent-mission">{{ t('agents.fields.missionShort') }}</label><input id="new-agent-mission" v-model="creating.mission" class="input"></div>
        <div><label class="label" for="new-agent-instructions">{{ t('agents.fields.instructions') }}</label><textarea id="new-agent-instructions" v-model="creating.instructions" class="input" rows="8" :placeholder="t('agents.instructionsPlaceholder')" /></div>
        <p class="muted text-xs">{{ t('agents.newAgentHint') }}</p>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="!creating?.name.trim()" @click="createAgent">{{ t('actions.create') }}</button>
      </template>
    </Modal>
  </div>
  <PageSkeleton v-else />
</template>
