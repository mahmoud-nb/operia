<script setup lang="ts">
import { Bot, Plus, Sparkles } from 'lucide-vue-next'

// Agent Studio : l'équipe d'agents par département, leurs modèles, leurs skills.
const { api, currentId, toast } = useApp()
const route = useRoute()

const data = ref<any>(null)
const tab = ref(route.query.skill ? 'skills' : 'agents')
const skill = ref<any>(null)
const skillDraft = ref({ name: '', description: '', content: '' })
const creating = ref<any>(null)
const newSkill = ref<any>(null)

const tabs = computed(() => [
  { id: 'agents', label: 'Agents', count: data.value?.agents.length },
  { id: 'skills', label: 'Skills', count: data.value?.skills.length },
])
const departments = computed(() => Object.entries<any>(data.value?.departments ?? {}).map(([id, meta]) => ({ id, ...meta, agents: data.value.agents.filter((a: any) => a.department === id) })).filter(d => d.agents.length))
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
  toast('Agent installé.', 'success')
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
  toast('Skill enregistré.', 'success')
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
  toast('Skill créé : attribuez-le à un agent depuis sa fiche.', 'success')
  await load()
}

const SKILL_TEMPLATE = `## Quand l'utiliser\n\n## Procédure\n1. \n\n## Critères de qualité\n- \n\n## Format attendu\n`

onMounted(load)
watch(currentId, load)
useLive(['agent.', 'agents.', 'run.finished', 'provider.'], load, 800)
</script>

<template>
  <div v-if="data">
    <PageHeader title="Agent Studio" subtitle="Configurez l'équipe : mission, instructions, modèle, skills, outils et permissions de chaque agent. Toute modification de comportement crée une version, avec retour arrière.">
      <button v-if="tab === 'agents'" class="btn btn-primary" @click="creating = { name: '', department: 'productivity', mission: '', instructions: '', modelTier: 'balanced' }"><Plus class="size-4" /> Nouvel agent</button>
      <button v-else class="btn btn-primary" @click="newSkill = { name: '', description: '', content: SKILL_TEMPLATE }"><Plus class="size-4" /> Nouveau skill</button>
    </PageHeader>
    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'agents'">
      <section v-for="department in departments" :key="department.id" class="mb-6">
        <h2 class="text-sm font-semibold">{{ department.label }} <span class="muted font-normal">· {{ department.focus }}</span></h2>
        <div class="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div v-for="agent in department.agents" :key="agent.slug" class="card flex flex-col p-4" :class="agent.enabled ? '' : 'opacity-60'">
            <div class="flex items-start justify-between gap-2">
              <NuxtLink :to="`/agents/${agent.slug}`" class="min-w-0">
                <p class="flex items-center gap-2 text-sm font-semibold hover:underline"><component :is="agent.slug === 'orchestrator' ? Sparkles : Bot" class="size-4 shrink-0 text-brand-500" /> <span class="truncate">{{ agent.name }}</span></p>
                <p class="muted text-xs">{{ agent.role }} · v{{ agent.version }}</p>
              </NuxtLink>
              <label v-if="agent.slug !== 'orchestrator'" class="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs">
                <input type="checkbox" :checked="agent.enabled" @change="toggle(agent)"> Actif
              </label>
            </div>
            <p class="mt-2 line-clamp-3 flex-1 text-sm">{{ agent.mission }}</p>
            <div class="mt-3 flex flex-wrap gap-1">
              <span v-for="slug in agent.skills" :key="slug" class="badge">{{ slug }}</span>
            </div>
            <div class="row-sep muted mt-3 flex items-center justify-between pt-2.5 text-xs">
              <span :title="data.models[agent.slug]?.reason">{{ data.models[agent.slug]?.label }} · {{ data.tiers[agent.modelTier]?.label }}</span>
              <span v-if="data.stats[agent.slug]">{{ data.stats[agent.slug].runs }} exéc.<template v-if="data.stats[agent.slug].rating ?? data.stats[agent.slug].autoScore"> · ★ {{ (data.stats[agent.slug].rating ?? data.stats[agent.slug].autoScore).toFixed(1) }}</template></span>
              <span v-else>jamais utilisé</span>
            </div>
          </div>
        </div>
      </section>

      <section v-if="data.available.length" class="card p-4">
        <h2 class="text-sm font-semibold">Agents disponibles dans le catalogue</h2>
        <div v-for="agent in data.available" :key="agent.slug" class="row-sep mt-2 flex items-center gap-3 pt-2">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ agent.name }} <span class="badge">{{ data.departments[agent.department]?.label }}</span></p>
            <p class="muted truncate text-xs">{{ agent.mission }}</p>
          </div>
          <button class="btn" @click="install(agent.slug)"><Plus class="size-4" /> Installer</button>
        </div>
      </section>
    </template>

    <template v-else>
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="item in data.skills" :key="item.slug" class="card p-4 text-left transition hover:border-brand-400" :class="item.enabled ? '' : 'opacity-60'" @click="openSkill(item.slug)">
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-semibold">{{ item.name }}</p>
            <span class="badge">{{ item.category }}</span>
          </div>
          <p class="muted mt-1 line-clamp-2 text-sm">{{ item.description }}</p>
          <p class="muted mt-2 text-xs">{{ usedBy(item.slug).map((a: any) => a.name).join(', ') || 'Non attribué' }}</p>
        </button>
      </div>
    </template>

    <Modal :open="Boolean(skill)" size="xl" :title="`Skill · ${skill?.skill.slug}`" @close="skill = null">
      <div v-if="skill" class="space-y-3">
        <div class="flex flex-wrap gap-2 text-xs">
          <span class="badge">origine : {{ skill.skill.origin }}</span>
          <span class="badge">v{{ skill.skill.version }}</span>
          <span class="badge">{{ skill.uses }} utilisation(s)</span>
          <span class="badge">utilisé par : {{ skill.usedBy.map((a: any) => a.name).join(', ') || 'aucun agent' }}</span>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Nom</label><input v-model="skillDraft.name" class="input"></div>
          <div><label class="label">Description (sert à l'orchestrateur pour choisir le skill)</label><input v-model="skillDraft.description" class="input"></div>
        </div>
        <div>
          <label class="label">Contenu du SKILL.md — procédure, critères de qualité, format attendu, exemples</label>
          <textarea v-model="skillDraft.content" class="input font-mono text-[13px]" rows="18" />
        </div>
      </div>
      <template #footer>
        <button class="btn btn-ghost mr-auto" @click="toggleSkill">{{ skill?.skill.enabled ? 'Désactiver' : 'Activer' }}</button>
        <button class="btn" @click="skill = null">Annuler</button>
        <button class="btn btn-primary" @click="saveSkill">Enregistrer</button>
      </template>
    </Modal>

    <Modal :open="Boolean(newSkill)" size="lg" title="Nouveau skill" @close="newSkill = null">
      <div v-if="newSkill" class="space-y-3">
        <div><label class="label">Nom</label><input v-model="newSkill.name" class="input" placeholder="Ex. : Réponse à un appel d'offres"></div>
        <div><label class="label">Description</label><input v-model="newSkill.description" class="input" placeholder="En une phrase : à quoi sert ce skill"></div>
        <div><label class="label">Contenu</label><textarea v-model="newSkill.content" class="input font-mono text-[13px]" rows="12" /></div>
      </div>
      <template #footer>
        <button class="btn" @click="newSkill = null">Annuler</button>
        <button class="btn btn-primary" @click="createSkill">Créer</button>
      </template>
    </Modal>

    <Modal :open="Boolean(creating)" size="lg" title="Nouvel agent" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Nom</label><input v-model="creating.name" class="input" placeholder="Ex. : Chargé du support"></div>
          <div>
            <label class="label">Département</label>
            <select v-model="creating.department" class="input">
              <option v-for="(meta, id) in data.departments" v-show="id !== 'orchestrator'" :key="id" :value="id">{{ meta.label }}</option>
            </select>
          </div>
        </div>
        <div><label class="label">Mission (une phrase)</label><input v-model="creating.mission" class="input"></div>
        <div><label class="label">Instructions</label><textarea v-model="creating.instructions" class="input" rows="8" placeholder="Rôle, méthode, règles à respecter…" /></div>
        <p class="muted text-xs">Skills, outils, modèle et permissions se règlent ensuite sur la fiche de l'agent.</p>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">Annuler</button>
        <button class="btn btn-primary" :disabled="!creating?.name.trim()" @click="createAgent">Créer</button>
      </template>
    </Modal>
  </div>
</template>
