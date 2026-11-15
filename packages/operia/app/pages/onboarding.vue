<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, FolderOpen, Github, Globe, Plus, StickyNote, Trash2 } from 'lucide-vue-next'

// Parcours d'initialisation : identité → découverte → questions ciblées →
// validation → configuration des agents → activation.
const { api, state, business, currentId, refresh, select, toast } = useApp()
const route = useRoute()

const STEPS = ['Identité', 'Découverte', 'Questions', 'Validation', 'Agents', 'Activation']
const step = ref(0)
const busy = ref(false)
const busyLabel = ref('')

// 1 — Identité
const identity = ref({ name: '', tagline: '', activity: '', mission: '', vision: '', values: '', country: 'France', language: 'fr', website: '', template: '' })
const templates = ref<any[]>([])
const suggested = ref('generic')
const more = ref(false)

// 2 — Découverte
const sources = ref<any[]>([])
const newSource = ref({ type: 'website', uri: '', content: '' })
const claudeSelection = ref<Record<string, { agents: string[], skills: string[] }>>({})

// 3/4 — Questions et validation
const questions = ref<any[]>([])
const answers = ref<Record<string, string>>({})
const memory = ref<any>(null)
const summary = ref('')

// 5 — Agents
const config = ref<any>(null)
const enabled = ref<string[]>([])
const models = ref<any>({})

// 6 — Activation
const plan = ref<any>(null)
const agents = ref<any[]>([])

const SOURCE_ICON: Record<string, any> = { website: Globe, folder: FolderOpen, github: Github, note: StickyNote }
const SOURCE_LABEL: Record<string, string> = { website: 'Adresse du site', folder: 'Chemin du dossier', github: 'Adresse du dépôt', note: 'Contenu de la note' }
const HORIZON: Record<string, string> = { now: 'Maintenant', next: 'Ensuite', later: 'Plus tard' }

/** Échéance proposée d'après l'horizon : un mois, trois mois, ou aucune. */
function defaultDue(horizon: string): string {
  const days = ({ now: 30, next: 90 } as Record<string, number>)[horizon]
  return days ? new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10) : ''
}
const openQuestions = computed(() => questions.value.filter(q => q.status === 'open'))
const entitiesByType = computed(() => {
  const groups = new Map<string, any[]>()
  for (const entity of memory.value?.entities ?? []) groups.set(entity.type, [...(groups.get(entity.type) ?? []), entity])
  return [...groups.entries()]
})

async function run<T>(label: string, job: () => Promise<T>): Promise<T | undefined> {
  busy.value = true
  busyLabel.value = label
  try {
    return await job()
  }
  catch {
    return undefined
  }
  finally {
    busy.value = false
    busyLabel.value = ''
  }
}

async function loadTemplates() {
  const result = await api('/templates', { query: { activity: identity.value.activity } })
  templates.value = result.templates
  suggested.value = result.suggested
  if (!identity.value.template || identity.value.template === 'generic') identity.value.template = result.suggested
}

async function loadStep() {
  if (step.value === 1) sources.value = await api('/sources')
  if (step.value === 2 || step.value === 3) {
    const [questionList, memoryData, full] = await Promise.all([api('/questions'), api('/memory'), api('/business')])
    questions.value = questionList
    memory.value = memoryData
    summary.value = full.summary
  }
  if (step.value === 4) {
    config.value = await api('/onboarding/config')
    enabled.value = config.value.agents.filter((a: any) => a.enabled).map((a: any) => a.slug)
    models.value = (await api('/agents')).tiers
  }
  if (step.value === 5 && !plan.value) {
    agents.value = (await api('/agents')).agents.filter((a: any) => a.enabled && a.slug !== 'orchestrator')
    await propose()
  }
}

async function init() {
  if (route.query.new || !business.value) {
    step.value = 0
    await loadTemplates()
    return
  }
  step.value = ({ discovery: 1, validation: 2, configuration: 4, active: 5 } as Record<string, number>)[business.value.status] ?? 1
  if (business.value.status === 'active') return navigateTo('/')
  await loadStep()
}

// ── 1
async function createBusiness() {
  if (!identity.value.name.trim()) return toast('Donnez un nom à votre business.', 'error')
  const created = await run('Création du business…', () => api('/businesses', { method: 'POST', body: identity.value }))
  if (!created) return
  await refresh()
  select(created.id)
  if (identity.value.website.trim()) newSource.value = { type: 'website', uri: identity.value.website.trim(), content: '' }
  step.value = 1
  await navigateTo('/onboarding', { replace: true })
  await loadStep()
}

// ── 2
async function addSource() {
  const source = await run('Lecture de la source…', () => api('/sources', { method: 'POST', body: newSource.value }))
  if (!source) return
  if (source.status === 'failed') toast(`Source inaccessible : ${source.error}`, 'error')
  newSource.value = { type: newSource.value.type, uri: '', content: '' }
  sources.value = await api('/sources')
  const claude = source.meta?.claude
  if (claude && (claude.agents.length || claude.skills.length)) {
    claudeSelection.value[source.id] = { agents: [], skills: claude.skills.map((s: any) => s.slug) }
  }
}
async function removeSource(id: string) {
  await api(`/sources/${id}`, { method: 'DELETE' })
  sources.value = await api('/sources')
}
function toggleClaude(sourceId: string, kind: 'agents' | 'skills', slug: string) {
  const selection = (claudeSelection.value[sourceId] ??= { agents: [], skills: [] })
  const index = selection[kind].indexOf(slug)
  if (index >= 0) selection[kind].splice(index, 1)
  else selection[kind].push(slug)
}
async function extract() {
  const done = await run("L'orchestrateur analyse vos sources…", async () => {
    for (const [sourceId, selection] of Object.entries(claudeSelection.value)) {
      if (selection.agents.length || selection.skills.length) await api(`/sources/${sourceId}/import-claude`, { method: 'POST', body: selection })
    }
    return api('/discovery/extract', { method: 'POST' })
  })
  if (!done) return
  await refresh()
  step.value = 2
  await loadStep()
}

// ── 3
async function answer(question: any, skip = false) {
  await run('Intégration de votre réponse…', () => api(`/questions/${question.id}/answer`, { method: 'POST', body: { answer: skip ? '' : answers.value[question.id] ?? '' } }))
  await loadStep()
}

// ── 4
async function validate() {
  await run('Validation…', () => api('/business/status', { method: 'POST', body: { status: 'configuration' } }))
  await refresh()
  step.value = 4
  await loadStep()
}

// ── 5
function toggleAgent(slug: string) {
  const index = enabled.value.indexOf(slug)
  if (index >= 0) enabled.value.splice(index, 1)
  else enabled.value.push(slug)
}
function toggleDepartment(id: string) {
  const slugs: string[] = config.value.agents.filter((a: any) => a.department === id).map((a: any) => a.slug)
  const all = slugs.every(s => enabled.value.includes(s))
  enabled.value = all ? enabled.value.filter(s => !slugs.includes(s)) : [...new Set([...enabled.value, ...slugs])]
}
async function configure() {
  if (!enabled.value.length) return toast('Activez au moins un agent.', 'error')
  const done = await run('Configuration des agents…', () => api('/onboarding/configure', { method: 'POST', body: { agents: enabled.value } }))
  if (!done) return
  plan.value = null
  step.value = 5
  await loadStep()
}

// ── 6
async function propose() {
  const proposal = await run("L'orchestrateur prépare vos objectifs et votre roadmap…", () => api('/onboarding/propose', { method: 'POST' })) ?? null
  if (proposal) for (const item of proposal.roadmap) item.dueDate ||= defaultDue(item.horizon)
  plan.value = proposal
}
async function activate() {
  const done = await run('Activation…', () => api('/onboarding/activate', { method: 'POST', body: plan.value }))
  if (!done) return
  await refresh()
  toast('Votre business est activé.', 'success')
  navigateTo('/')
}

let activityTimer: ReturnType<typeof setTimeout> | undefined
watch(() => identity.value.activity, () => {
  clearTimeout(activityTimer)
  activityTimer = setTimeout(loadTemplates, 500)
})
onMounted(init)
watch(() => route.query.new, init)
</script>

<template>
  <div class="mx-auto max-w-4xl">
    <div class="mb-6 text-center">
      <h1 class="text-2xl font-semibold tracking-tight">{{ step === 0 ? 'Nouveau business' : business?.name }}</h1>
      <p class="muted mt-1 text-sm">L'orchestrateur apprend votre métier progressivement : il lit vos sources, puis ne pose que les questions nécessaires.</p>
    </div>

    <ol class="mb-8 flex items-center justify-center gap-1 text-xs">
      <li v-for="(label, index) in STEPS" :key="label" class="flex items-center gap-1">
        <span class="flex size-6 items-center justify-center rounded-full font-semibold" :class="index < step ? 'bg-emerald-500 text-white' : index === step ? 'bg-brand-600 text-white' : 'bg-[var(--surface-2)] text-[var(--muted)]'">
          <Check v-if="index < step" class="size-3.5" /><span v-else>{{ index + 1 }}</span>
        </span>
        <span class="hidden sm:inline" :class="index === step ? 'font-semibold' : 'muted'">{{ label }}</span>
        <span v-if="index < STEPS.length - 1" class="mx-1 h-px w-5 sm:w-8" style="background: var(--border)" />
      </li>
    </ol>

    <div v-if="busy" class="mb-4 flex items-center gap-2 rounded-xl bg-blue-500/10 px-4 py-3 text-sm text-blue-700 dark:text-blue-300">
      <span class="size-2 animate-pulse rounded-full bg-current" /> {{ busyLabel }}
    </div>

    <!-- 1 — Identité -->
    <section v-if="step === 0" class="card space-y-4 p-6">
      <div class="grid gap-4 sm:grid-cols-2">
        <div><label class="label">Nom du business *</label><input v-model="identity.name" class="input" placeholder="Ex. : surgeMedia" autofocus></div>
        <div><label class="label">Site web</label><input v-model="identity.website" class="input" placeholder="https://…"></div>
      </div>
      <div>
        <label class="label">Votre activité, en une ou deux phrases</label>
        <textarea v-model="identity.activity" class="input" rows="3" placeholder="Ex. : Je développe une plateforme de gestion et d'optimisation des médias pour les applications web." />
      </div>
      <div><label class="label">Slogan</label><input v-model="identity.tagline" class="input"></div>

      <button class="muted text-xs underline" @click="more = !more">{{ more ? 'Masquer' : 'Ajouter' }} mission, vision, valeurs, pays et langue</button>
      <div v-if="more" class="grid gap-4 sm:grid-cols-2">
        <div><label class="label">Mission</label><textarea v-model="identity.mission" class="input" rows="2" /></div>
        <div><label class="label">Vision</label><textarea v-model="identity.vision" class="input" rows="2" /></div>
        <div class="sm:col-span-2"><label class="label">Valeurs</label><input v-model="identity.values" class="input"></div>
        <div><label class="label">Pays</label><input v-model="identity.country" class="input"></div>
        <div><label class="label">Langue de travail</label><select v-model="identity.language" class="input"><option value="fr">Français</option><option value="en">English</option><option value="es">Español</option><option value="de">Deutsch</option></select></div>
      </div>

      <div>
        <label class="label">Template métier</label>
        <div class="grid gap-2 sm:grid-cols-3">
          <button v-for="template in templates" :key="template.id" type="button" class="rounded-lg border p-3 text-left transition" :class="identity.template === template.id ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500' : 'border-[var(--border)]'" @click="identity.template = template.id">
            <p class="text-sm font-semibold">{{ template.name }} <span v-if="template.id === suggested && suggested !== 'generic'" class="badge !bg-brand-500/15 !text-brand-600">suggéré</span></p>
            <p class="muted mt-0.5 line-clamp-2 text-xs">{{ template.description }}</p>
            <p class="muted mt-1 text-[11px]">{{ template.agents.length }} agents · {{ template.kpis.length }} indicateurs</p>
          </button>
        </div>
        <p class="muted mt-1 text-xs">Le template préconfigure agents, skills, indicateurs et workflows. Tout reste modifiable ensuite.</p>
      </div>
      <div class="flex justify-end"><button class="btn btn-primary" :disabled="busy" @click="createBusiness">Continuer <ArrowRight class="size-4" /></button></div>
    </section>

    <!-- 2 — Découverte -->
    <section v-else-if="step === 1" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">Où l'orchestrateur peut-il se renseigner ?</h2>
        <p class="muted mt-1 text-sm">Site web, dossier local (README, documentation, fichiers <code>.claude</code>), dépôt GitHub, ou une note collée. Les sources sont lues comme des documents : rien n'est exécuté.</p>
        <div class="mt-4 flex flex-wrap items-end gap-2">
          <div>
            <label class="label" for="source-type">Type de source</label>
            <select id="source-type" v-model="newSource.type" class="input !w-44">
              <option value="website">Site web</option>
              <option value="folder">Dossier local</option>
              <option value="github">Dépôt GitHub</option>
              <option value="note">Note libre</option>
            </select>
          </div>
          <div class="min-w-64 flex-1">
            <label class="label" for="source-value">{{ SOURCE_LABEL[newSource.type] }}</label>
            <textarea v-if="newSource.type === 'note'" id="source-value" v-model="newSource.content" class="input" rows="3" placeholder="Présentation, grille tarifaire, notes…" />
            <input v-else id="source-value" v-model="newSource.uri" class="input" :placeholder="{ website: 'https://votre-site.com', folder: 'C:\\projets\\mon-produit', github: 'github.com/proprietaire/depot' }[newSource.type as 'website']" @keydown.enter="addSource">
          </div>
          <button class="btn" :disabled="busy || (newSource.type === 'note' ? !newSource.content.trim() : !newSource.uri.trim())" @click="addSource"><Plus class="size-4" /> Ajouter</button>
        </div>

        <div class="mt-4 space-y-2">
          <div v-for="source in sources" :key="source.id" class="rounded-lg border p-3" style="border-color: var(--border)">
            <div class="flex items-start gap-3">
              <component :is="SOURCE_ICON[source.type]" class="muted mt-0.5 size-4 shrink-0" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ source.title || source.uri }}</p>
                <p class="muted truncate text-xs">{{ source.uri }} · {{ formatTokens(source.size) }} caractères lus<template v-if="source.meta?.pages"> · {{ source.meta.pages.length }} page(s)</template></p>
                <p v-if="source.error" class="text-xs text-red-500">{{ source.error }}</p>
              </div>
              <StatusBadge :status="source.status" />
              <button class="btn btn-ghost !p-1.5" aria-label="Retirer" @click="removeSource(source.id)"><Trash2 class="size-4" /></button>
            </div>
            <div v-if="source.meta?.claude && (source.meta.claude.agents.length || source.meta.claude.skills.length || source.meta.claude.mcpServers.length)" class="mt-3 rounded-lg p-3 text-sm" style="background: var(--surface-2)">
              <p class="font-medium">Configuration Claude Code détectée — que voulez-vous importer ?</p>
              <div v-if="source.meta.claude.skills.length" class="mt-2">
                <p class="label">Skills</p>
                <label v-for="skill in source.meta.claude.skills" :key="skill.slug" class="flex items-start gap-2 py-0.5">
                  <input type="checkbox" class="mt-1" :checked="claudeSelection[source.id]?.skills.includes(skill.slug)" @change="toggleClaude(source.id, 'skills', skill.slug)">
                  <span>{{ skill.slug }} <span class="muted text-xs">— {{ skill.description.slice(0, 110) }}</span></span>
                </label>
              </div>
              <div v-if="source.meta.claude.agents.length" class="mt-2">
                <p class="label">Agents (importés désactivés et en lecture seule, à relire dans l'Agent Studio)</p>
                <label v-for="agent in source.meta.claude.agents" :key="agent.slug" class="flex items-start gap-2 py-0.5">
                  <input type="checkbox" class="mt-1" :checked="claudeSelection[source.id]?.agents.includes(agent.slug)" @change="toggleClaude(source.id, 'agents', agent.slug)">
                  <span>{{ agent.slug }} <span class="muted text-xs">— {{ agent.description.slice(0, 110) }}</span></span>
                </label>
              </div>
              <p v-if="source.meta.claude.mcpServers.length" class="muted mt-2 text-xs">Serveurs MCP repérés (non lancés, à ajouter vous-même dans Connecteurs si vous le souhaitez) : {{ source.meta.claude.mcpServers.map((s: any) => s.name).join(', ') }}</p>
            </div>
          </div>
        </div>
      </div>
      <div class="flex items-center justify-between">
        <p class="muted text-xs">{{ sources.length ? '' : "Sans source, l'orchestrateur partira de votre description et posera davantage de questions." }}</p>
        <button class="btn btn-primary" :disabled="busy" @click="extract">Analyser et extraire la connaissance <ArrowRight class="size-4" /></button>
      </div>
    </section>

    <!-- 3 — Questions ciblées -->
    <section v-else-if="step === 2" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">Ce que l'orchestrateur a compris</h2>
        <p class="mt-2 text-sm">{{ summary || 'Résumé indisponible.' }}</p>
        <p class="muted mt-2 text-xs">{{ memory?.entities.length ?? 0 }} entité(s) enregistrée(s) · contexte complet à {{ memory?.completeness.score ?? 0 }} %</p>
      </div>
      <div class="card p-6">
        <h2 class="text-base font-semibold">{{ openQuestions.length ? `${openQuestions.length} question(s) pour compléter le contexte` : 'Aucune question en attente' }}</h2>
        <p class="muted mt-1 text-sm">Uniquement ce que vos sources ne disent pas. Chaque réponse enrichit la mémoire ; vous pouvez passer et y revenir plus tard.</p>
        <div v-for="question in openQuestions" :key="question.id" class="mt-4 rounded-lg border p-4" style="border-color: var(--border)">
          <p class="text-sm font-medium">{{ question.question }}</p>
          <p v-if="question.why" class="muted text-xs">{{ question.why }}</p>
          <label class="label mt-2" :for="`answer-${question.id}`">Votre réponse</label>
          <textarea :id="`answer-${question.id}`" v-model="answers[question.id]" class="input" rows="2" />
          <div class="mt-2 flex gap-2">
            <button class="btn btn-primary" :disabled="busy || !answers[question.id]?.trim()" @click="answer(question)">Répondre</button>
            <button class="btn btn-ghost" :disabled="busy" @click="answer(question, true)">Passer</button>
          </div>
        </div>
      </div>
      <div class="flex justify-between">
        <button class="btn" @click="step = 1; loadStep()"><ArrowLeft class="size-4" /> Sources</button>
        <button class="btn btn-primary" :disabled="busy" @click="step = 3; loadStep()">{{ openQuestions.length ? 'Continuer sans tout renseigner' : 'Continuer' }} <ArrowRight class="size-4" /></button>
      </div>
    </section>

    <!-- 4 — Validation -->
    <section v-else-if="step === 3" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">Résumé de votre business — est-ce exact ?</h2>
        <p class="mt-2 text-sm">{{ summary }}</p>
        <div v-for="[type, list] in entitiesByType" :key="type" class="mt-4">
          <p class="label">{{ memory.entityTypes[type]?.plural ?? type }}</p>
          <ul class="space-y-1 text-sm">
            <li v-for="entity in list" :key="entity.id"><strong>{{ entity.name }}</strong><span v-if="entity.summary" class="muted"> — {{ entity.summary }}</span></li>
          </ul>
        </div>
        <details v-for="doc in memory?.docs.filter((d: any) => d.content.trim())" :key="doc.id" class="mt-4">
          <summary class="cursor-pointer text-sm font-medium">{{ doc.title }}</summary>
          <div class="mt-2 rounded-lg p-4" style="background: var(--surface-2)"><Md :source="doc.content" /></div>
        </details>
        <p v-if="memory?.completeness.checks.some((c: any) => !c.ok)" class="mt-4 rounded-lg bg-amber-500/15 p-3 text-sm text-amber-800 dark:text-amber-200">
          Encore à préciser : {{ memory.completeness.checks.filter((c: any) => !c.ok).map((c: any) => c.label).join(' · ') }}. L'orchestrateur vous le rappellera au bon moment.
        </p>
        <p class="muted mt-3 text-xs">Tout reste modifiable dans « Mémoire ».</p>
      </div>
      <div class="flex justify-between">
        <button class="btn" @click="step = 2; loadStep()"><ArrowLeft class="size-4" /> Questions</button>
        <button class="btn btn-primary" :disabled="busy" @click="validate"><Check class="size-4" /> Je valide ce résumé</button>
      </div>
    </section>

    <!-- 5 — Agents -->
    <section v-else-if="step === 4 && config" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">Votre équipe d'agents</h2>
        <p class="muted mt-1 text-sm">Préconfigurée par le template « {{ config.template?.name }} ». Activez ce dont vous avez besoin : mieux vaut peu d'agents bien utilisés. Vous pourrez en ajouter à tout moment.</p>
        <div v-for="(meta, id) in config.departments" v-show="id !== 'orchestrator' && config.agents.some((a: any) => a.department === id)" :key="id" class="mt-5">
          <div class="flex items-center justify-between">
            <p class="text-sm font-semibold">{{ meta.label }} <span class="muted font-normal">· {{ meta.focus }}</span></p>
            <button class="muted text-xs underline" @click="toggleDepartment(String(id))">Tout activer / désactiver</button>
          </div>
          <label v-for="agent in config.agents.filter((a: any) => a.department === id)" :key="agent.slug" class="mt-2 flex cursor-pointer items-start gap-3 rounded-lg border p-3" :class="enabled.includes(agent.slug) ? 'border-brand-500/60 bg-brand-500/5' : ''" style="border-color: var(--border)">
            <input type="checkbox" class="mt-1" :checked="enabled.includes(agent.slug)" @change="toggleAgent(agent.slug)">
            <span class="min-w-0">
              <span class="text-sm font-medium">{{ agent.name }}</span>
              <span class="badge ml-2">modèle {{ models[agent.modelTier]?.label }}</span>
              <span class="muted block text-xs">{{ agent.mission }}</span>
              <span class="muted block text-[11px]">Skills : {{ agent.skills.join(', ') }}</span>
            </span>
          </label>
        </div>
      </div>
      <div class="flex items-center justify-between">
        <p class="muted text-xs">{{ enabled.length }} agent(s) + l'orchestrateur</p>
        <button class="btn btn-primary" :disabled="busy" @click="configure">Continuer <ArrowRight class="size-4" /></button>
      </div>
    </section>

    <!-- 6 — Activation -->
    <section v-else-if="step === 5" class="space-y-4">
      <div v-if="plan" class="card p-6">
        <h2 class="text-base font-semibold">Objectifs proposés</h2>
        <p class="muted mt-1 text-sm">Ajustez, supprimez, complétez : c'est vous qui validez.</p>
        <div v-for="(goal, index) in plan.goals" :key="index" class="mt-3 rounded-lg border p-3" style="border-color: var(--border)">
          <div class="grid items-end gap-2 sm:grid-cols-12">
            <div class="sm:col-span-4"><label class="label" :for="`goal-name-${index}`">Objectif</label><input :id="`goal-name-${index}`" v-model="goal.name" class="input"></div>
            <div class="sm:col-span-3"><label class="label" :for="`goal-metric-${index}`">Indicateur</label><input :id="`goal-metric-${index}`" v-model="goal.metric" class="input"></div>
            <div class="sm:col-span-2"><label class="label" :for="`goal-target-${index}`">Cible</label><input :id="`goal-target-${index}`" v-model="goal.target" class="input"></div>
            <div class="sm:col-span-2"><label class="label" :for="`goal-deadline-${index}`">Échéance</label><input :id="`goal-deadline-${index}`" v-model="goal.deadline" class="input"></div>
            <button class="btn btn-ghost sm:col-span-1" :aria-label="`Retirer l'objectif ${Number(index) + 1}`" @click="plan.goals.splice(index, 1)"><Trash2 class="size-4" /></button>
          </div>
        </div>
        <button class="btn mt-3" @click="plan.goals.push({ name: '', metric: '', target: '', deadline: '' })"><Plus class="size-4" /> Ajouter un objectif</button>

        <h2 class="mt-8 text-base font-semibold">Roadmap proposé</h2>
        <p class="muted mt-1 text-sm">Les échéances sont proposées d'après l'horizon : un mois pour « Maintenant », trois mois pour « Ensuite ». Ajustez-les librement.</p>
        <div v-for="(item, index) in plan.roadmap" :key="index" class="mt-3 rounded-lg border p-3" style="border-color: var(--border)">
          <div class="grid items-end gap-2 sm:grid-cols-12">
            <div class="sm:col-span-4"><label class="label" :for="`item-title-${index}`">Chantier</label><input :id="`item-title-${index}`" v-model="item.title" class="input"></div>
            <div class="sm:col-span-2">
              <label class="label" :for="`item-horizon-${index}`">Horizon</label>
              <select :id="`item-horizon-${index}`" v-model="item.horizon" class="input" @change="item.dueDate = defaultDue(item.horizon)"><option v-for="(label, id) in HORIZON" :key="id" :value="id">{{ label }}</option></select>
            </div>
            <div class="sm:col-span-3">
              <label class="label" :for="`item-agent-${index}`">Responsable</label>
              <select :id="`item-agent-${index}`" v-model="item.agent" class="input"><option value="">Vous</option><option v-for="agent in agents" :key="agent.slug" :value="agent.slug">{{ agent.name }}</option></select>
            </div>
            <div class="sm:col-span-2"><label class="label" :for="`item-due-${index}`">Échéance</label><input :id="`item-due-${index}`" v-model="item.dueDate" type="date" class="input"></div>
            <button class="btn btn-ghost sm:col-span-1" :aria-label="`Retirer le chantier ${Number(index) + 1}`" @click="plan.roadmap.splice(index, 1)"><Trash2 class="size-4" /></button>
          </div>
          <div class="mt-2"><label class="label" :for="`item-description-${index}`">Description</label><input :id="`item-description-${index}`" v-model="item.description" class="input"></div>
        </div>
        <button class="btn mt-3" @click="plan.roadmap.push({ title: '', description: '', horizon: 'next', agent: '', priority: 2, dueDate: defaultDue('next') })"><Plus class="size-4" /> Ajouter un chantier</button>
      </div>
      <EmptyState v-else-if="!busy" title="Proposition indisponible" text="La génération a échoué. Vous pouvez la relancer.">
        <button class="btn btn-primary" @click="propose">Relancer</button>
      </EmptyState>
      <div v-if="plan" class="flex justify-between">
        <button class="btn" :disabled="busy" @click="plan = null; propose()">Regénérer</button>
        <button class="btn btn-primary" :disabled="busy" @click="activate"><Check class="size-4" /> Activer mon business</button>
      </div>
    </section>

    <p v-if="state?.simulation" class="muted mt-6 text-center text-xs">
      Mode simulation : aucun modèle IA configuré, les analyses sont des gabarits. <NuxtLink to="/settings" class="underline">Ajouter une clé API</NuxtLink> pour un vrai travail d'analyse.
    </p>
  </div>
</template>
