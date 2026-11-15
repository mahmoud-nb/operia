<script setup lang="ts">
import { FolderOpen, Github, Globe, Pencil, Plus, RefreshCw, Search, StickyNote, Trash2 } from 'lucide-vue-next'

// Business Memory : le cerveau métier. Documents Markdown par domaine, entités
// structurées, graphe de relations, sources et questions de l'orchestrateur.
const { api, currentId, toast } = useApp()
const route = useRoute()

const tab = ref(String(route.query.tab ?? 'overview'))
const data = ref<any>(null)
const graph = ref<any>(null)
const sources = ref<any[]>([])
const questions = ref<any[]>([])

const section = ref('identity')
const editing = ref(false)
const draft = ref('')
const entityType = ref('all')
const entity = ref<any>(null)
const entityData = ref('')
const answers = ref<Record<string, string>>({})
const answering = ref('')
const query = ref('')
const hits = ref<any[] | null>(null)
const newSource = ref({ type: 'website', uri: '', content: '' })
const scanning = ref(false)

const tabs = computed(() => [
  { id: 'overview', label: "Vue d'ensemble" },
  { id: 'docs', label: 'Documents' },
  { id: 'entities', label: 'Entités', count: data.value?.entities.length },
  { id: 'graph', label: 'Graphe de connaissance' },
  { id: 'sources', label: 'Sources', count: sources.value.length },
  { id: 'questions', label: 'Questions', count: questions.value.filter(q => q.status === 'open').length },
])
const doc = computed(() => data.value?.docs.find((d: any) => d.id === section.value))
const types = computed(() => [...new Set<string>(data.value?.entities.map((e: any) => e.type) ?? [])])
const entities = computed(() => (data.value?.entities ?? []).filter((e: any) => entityType.value === 'all' || e.type === entityType.value))
const typeLabel = (type: string, plural = false) => data.value?.entityTypes[type]?.[plural ? 'plural' : 'label'] ?? type
const SOURCE_ICON: Record<string, any> = { website: Globe, folder: FolderOpen, github: Github, note: StickyNote }

async function load() {
  if (!currentId.value) return
  const [memory, sourceList, questionList] = await Promise.all([api('/memory'), api('/sources'), api('/questions')])
  data.value = memory
  sources.value = sourceList
  questions.value = questionList
  if (tab.value === 'graph') graph.value = await api('/graph')
}

function startEdit() {
  draft.value = doc.value?.content ?? ''
  editing.value = true
}
async function saveDoc() {
  await api(`/memory/docs/${section.value}`, { method: 'PUT', body: { content: draft.value } })
  editing.value = false
  toast('Document enregistré.', 'success')
  await load()
}

function openEntity(item?: any) {
  entity.value = item ? { ...item } : { id: null, type: entityType.value === 'all' ? 'product' : entityType.value, name: '', summary: '', data: {} }
  entityData.value = JSON.stringify(entity.value.data ?? {}, null, 2)
}
async function saveEntity() {
  let parsed: Record<string, any>
  try {
    parsed = JSON.parse(entityData.value || '{}')
  }
  catch {
    return toast('Les attributs doivent être un objet JSON valide.', 'error')
  }
  const body = { type: entity.value.type, name: entity.value.name, summary: entity.value.summary, data: parsed }
  if (entity.value.id) await api(`/entities/${entity.value.id}`, { method: 'PATCH', body })
  else await api('/entities', { method: 'POST', body })
  entity.value = null
  await load()
}
async function removeEntity() {
  await api(`/entities/${entity.value.id}`, { method: 'DELETE' })
  entity.value = null
  await load()
}

async function answer(question: any, skip = false) {
  answering.value = question.id
  try {
    await api(`/questions/${question.id}/answer`, { method: 'POST', body: { answer: skip ? '' : answers.value[question.id] ?? '' } })
    if (!skip) toast('Réponse intégrée à la mémoire.', 'success')
    await load()
  }
  finally {
    answering.value = ''
  }
}

async function addSource() {
  scanning.value = true
  try {
    const source = await api('/sources', { method: 'POST', body: newSource.value })
    toast(source.status === 'failed' ? `Source inaccessible : ${source.error}` : 'Source analysée.', source.status === 'failed' ? 'error' : 'success')
    newSource.value = { type: newSource.value.type, uri: '', content: '' }
    await load()
  }
  finally {
    scanning.value = false
  }
}
async function rescan(source: any) {
  await api(`/sources/${source.id}/scan`, { method: 'POST' })
  await load()
}
async function removeSource(source: any) {
  await api(`/sources/${source.id}`, { method: 'DELETE' })
  await load()
}
async function extract() {
  scanning.value = true
  try {
    await api('/discovery/extract', { method: 'POST' })
    toast('Connaissance extraite des sources.', 'success')
    await load()
  }
  finally {
    scanning.value = false
  }
}

async function search() {
  hits.value = query.value.trim() ? await api('/memory/search', { query: { q: query.value } }) : null
}

function selectNode(node: any) {
  if (node.kind !== 'entity') return
  const found = data.value.entities.find((e: any) => e.id === node.id)
  if (found) openEntity(found)
}

onMounted(load)
watch(currentId, load)
watch(tab, async (value) => {
  if (value === 'graph') graph.value = await api('/graph')
})
useLive(['memory.', 'entity.', 'question.', 'knowledge.', 'source.'], load, 500)
</script>

<template>
  <div v-if="data">
    <PageHeader title="Mémoire du business" subtitle="La connaissance commune à tous les agents. Chaque réponse, chaque source et chaque mission l'enrichit ; vous gardez la main sur tout son contenu.">
      <form class="flex gap-2" @submit.prevent="search">
        <input v-model="query" class="input w-56" placeholder="Rechercher dans la mémoire…" aria-label="Rechercher dans la mémoire">
        <button class="btn" aria-label="Rechercher"><Search class="size-4" /></button>
      </form>
    </PageHeader>

    <div v-if="hits" class="card mb-5 p-4">
      <div class="mb-2 flex items-center justify-between">
        <p class="text-sm font-semibold">{{ hits.length }} résultat(s) pour « {{ query }} »</p>
        <button class="btn btn-ghost !py-1 text-xs" @click="hits = null; query = ''">Fermer</button>
      </div>
      <div v-for="hit in hits" :key="hit.ref + hit.excerpt" class="row-sep py-2">
        <p class="text-sm font-medium">{{ hit.title }}</p>
        <p class="muted line-clamp-2 text-xs">{{ hit.excerpt }}</p>
      </div>
    </div>

    <Tabs v-model="tab" :tabs="tabs" />

    <!-- Vue d'ensemble -->
    <template v-if="tab === 'overview'">
      <div class="grid gap-5 lg:grid-cols-3">
        <div class="card p-5 text-center">
          <p class="muted text-xs">Complétude du contexte</p>
          <p class="mt-2 text-4xl font-semibold" :class="data.completeness.score >= 80 ? 'text-emerald-500' : data.completeness.score >= 50 ? 'text-amber-500' : 'text-red-500'">{{ data.completeness.score }} %</p>
          <p class="muted mt-2 text-xs">Plus le contexte est complet, plus le travail des agents est précis.</p>
        </div>
        <div class="card p-4 lg:col-span-2">
          <div v-for="item in data.docs" :key="item.id" class="mb-2.5 last:mb-0">
            <div class="flex items-center justify-between text-xs">
              <button class="font-medium hover:underline" @click="section = item.id; tab = 'docs'">{{ item.title }}</button>
              <span class="muted">{{ data.completeness.bySection[item.id] !== undefined ? `${data.completeness.bySection[item.id]} %` : 'libre' }}</span>
            </div>
            <div class="mt-1 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
              <div class="h-full rounded-full bg-brand-500" :style="{ width: `${data.completeness.bySection[item.id] ?? (item.length ? 100 : 0)}%` }" />
            </div>
          </div>
        </div>
      </div>
      <div class="card mt-5">
        <h2 class="px-4 py-3 text-sm font-semibold">Ce que l'outil doit savoir</h2>
        <div v-for="check in data.completeness.checks" :key="check.id" class="row-sep flex items-start gap-3 px-4 py-2.5">
          <span class="mt-1 size-2.5 shrink-0 rounded-full" :class="check.ok ? 'bg-emerald-500' : 'bg-amber-500'" />
          <div class="min-w-0">
            <p class="text-sm" :class="check.ok ? 'muted' : 'font-medium'">{{ check.label }}</p>
            <p v-if="!check.ok" class="muted text-xs">{{ check.why }}</p>
          </div>
        </div>
      </div>
    </template>

    <!-- Documents -->
    <template v-else-if="tab === 'docs'">
      <div class="grid gap-5 lg:grid-cols-4">
        <nav class="space-y-1">
          <button v-for="item in data.docs" :key="item.id" class="block w-full rounded-lg px-3 py-2 text-left text-sm" :class="section === item.id ? 'bg-brand-500/10 font-medium' : 'hover:bg-[var(--surface-2)]'" @click="section = item.id; editing = false">
            {{ item.title }}
            <span class="muted block text-[11px]">{{ item.length ? `${item.length} caractères` : 'vide' }}</span>
          </button>
        </nav>
        <div class="card p-5 lg:col-span-3">
          <div class="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 class="text-base font-semibold">{{ doc?.title }}</h2>
              <p class="muted text-xs">{{ doc?.hint }} · fichier <code>{{ section }}.md</code></p>
            </div>
            <button v-if="!editing" class="btn" @click="startEdit"><Pencil class="size-4" /> Modifier</button>
          </div>
          <template v-if="editing">
            <textarea v-model="draft" class="input font-mono text-[13px]" rows="20" placeholder="Markdown…" />
            <div class="mt-3 flex justify-end gap-2">
              <button class="btn" @click="editing = false">Annuler</button>
              <button class="btn btn-primary" @click="saveDoc">Enregistrer</button>
            </div>
          </template>
          <Md v-else-if="doc?.content.trim()" :source="doc.content" />
          <EmptyState v-else title="Document vide" text="Il se remplira au fil des réponses et des missions, ou rédigez-le vous-même." />
        </div>
      </div>
    </template>

    <!-- Entités -->
    <template v-else-if="tab === 'entities'">
      <div class="mb-4 flex flex-wrap items-center gap-1.5">
        <button class="btn !py-1 text-xs" :class="entityType === 'all' ? 'btn-primary' : ''" @click="entityType = 'all'">Toutes</button>
        <button v-for="type in types" :key="type" class="btn !py-1 text-xs" :class="entityType === type ? 'btn-primary' : ''" @click="entityType = type">{{ typeLabel(type, true) }}</button>
        <button class="btn btn-primary ml-auto" @click="openEntity()"><Plus class="size-4" /> Ajouter</button>
      </div>
      <EmptyState v-if="!entities.length" title="Aucune entité" text="Produits, segments, concurrents, prospects, objectifs… Ajoutez-les ici ou laissez les agents les découvrir." />
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <thead><tr class="muted text-left text-xs"><th class="px-4 py-2 font-medium">Type</th><th class="px-4 py-2 font-medium">Nom</th><th class="px-4 py-2 font-medium">Résumé</th><th class="px-4 py-2 font-medium">Origine</th></tr></thead>
          <tbody>
            <tr v-for="item in entities" :key="item.id" class="row-sep cursor-pointer hover:bg-[var(--surface-2)]" @click="openEntity(item)">
              <td class="px-4 py-2"><span class="badge">{{ typeLabel(item.type) }}</span></td>
              <td class="px-4 py-2 font-medium">{{ item.name }}</td>
              <td class="muted max-w-md truncate px-4 py-2">{{ item.summary }}</td>
              <td class="muted px-4 py-2 text-xs whitespace-nowrap">{{ item.origin }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- Graphe -->
    <template v-else-if="tab === 'graph'">
      <div class="card p-2">
        <GraphView v-if="graph && graph.nodes.length > 1" :nodes="graph.nodes" :edges="graph.edges" @select="selectNode" />
        <EmptyState v-else title="Graphe vide" text="Le graphe se construit à mesure que des entités et des relations entrent dans la mémoire." />
      </div>
      <p class="muted mt-2 text-xs">Traits pleins : structure (business → domaines → entités). Traits pointillés : relations entre entités (cible, concurrence, inclut…). Cliquez sur une entité pour l'ouvrir.</p>
    </template>

    <!-- Sources -->
    <template v-else-if="tab === 'sources'">
      <div class="card mb-5 p-4">
        <p class="mb-3 text-sm font-semibold">Ajouter une source</p>
        <div class="flex flex-wrap items-end gap-2">
          <div>
            <label class="label" for="memory-source-type">Type de source</label>
            <select id="memory-source-type" v-model="newSource.type" class="input !w-44">
              <option value="website">Site web</option>
              <option value="folder">Dossier local</option>
              <option value="github">Dépôt GitHub</option>
              <option value="note">Note libre</option>
            </select>
          </div>
          <div class="min-w-64 flex-1">
            <label class="label" for="memory-source-value">{{ { website: 'Adresse du site', folder: 'Chemin du dossier', github: 'Adresse du dépôt', note: 'Contenu de la note' }[newSource.type as 'website'] }}</label>
            <textarea v-if="newSource.type === 'note'" id="memory-source-value" v-model="newSource.content" class="input" rows="2" placeholder="Collez un texte : présentation, grille tarifaire, notes…" />
            <input v-else id="memory-source-value" v-model="newSource.uri" class="input" :placeholder="{ website: 'https://votre-site.com', folder: 'C:\\projets\\mon-produit', github: 'github.com/proprietaire/depot' }[newSource.type as 'website']">
          </div>
          <button class="btn btn-primary" :disabled="scanning" @click="addSource">{{ scanning ? 'Analyse…' : 'Analyser' }}</button>
        </div>
        <p class="muted mt-2 text-xs">Les sources sont lues, jamais exécutées. Un dossier local donne accès aux README, à la documentation et aux fichiers <code>.claude</code>.</p>
      </div>
      <div class="space-y-2">
        <div v-for="source in sources" :key="source.id" class="card flex items-start gap-3 p-3">
          <component :is="SOURCE_ICON[source.type]" class="muted mt-0.5 size-4 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ source.title || source.uri }}</p>
            <p class="muted truncate text-xs">{{ source.uri }} · {{ formatTokens(source.size) }} caractères</p>
            <p v-if="source.error" class="text-xs text-red-500">{{ source.error }}</p>
          </div>
          <StatusBadge :status="source.status" />
          <button v-if="source.type !== 'note'" class="btn btn-ghost !p-1.5" title="Relire la source" @click="rescan(source)"><RefreshCw class="size-4" /></button>
          <button class="btn btn-ghost !p-1.5" title="Retirer" @click="removeSource(source)"><Trash2 class="size-4" /></button>
        </div>
      </div>
      <button v-if="sources.some(s => s.status === 'scanned')" class="btn mt-4" :disabled="scanning" @click="extract"><RefreshCw class="size-4" /> Relancer l'extraction de connaissance</button>
    </template>

    <!-- Questions -->
    <template v-else>
      <EmptyState v-if="!questions.length" title="Aucune question" text="L'orchestrateur ne pose que les questions nécessaires, quand une information indispensable manque." />
      <div class="space-y-3">
        <div v-for="question in questions" :key="question.id" class="card p-4" :class="question.status !== 'open' ? 'opacity-70' : ''">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge">{{ data.sections.find((s: any) => s.id === question.topic)?.title ?? question.topic }}</span>
            <StatusBadge v-if="question.status !== 'open'" :label="question.status === 'answered' ? 'Répondu' : 'Passée'" :tone="question.status === 'answered' ? 'green' : 'gray'" />
          </div>
          <p class="mt-2 text-sm font-medium">{{ question.question }}</p>
          <p v-if="question.why" class="muted text-xs">{{ question.why }}</p>
          <template v-if="question.status === 'open'">
            <label class="label mt-3" :for="`answer-${question.id}`">Votre réponse</label>
            <textarea :id="`answer-${question.id}`" v-model="answers[question.id]" class="input" rows="2" />
            <div class="mt-2 flex gap-2">
              <button class="btn btn-primary" :disabled="answering === question.id || !answers[question.id]?.trim()" @click="answer(question)">{{ answering === question.id ? 'Intégration…' : 'Répondre' }}</button>
              <button class="btn btn-ghost" @click="answer(question, true)">Passer</button>
            </div>
          </template>
          <p v-else-if="question.answer" class="mt-2 rounded-lg p-2.5 text-sm" style="background: var(--surface-2)">{{ question.answer }}</p>
        </div>
      </div>
    </template>

    <Modal :open="Boolean(entity)" size="md" :title="entity?.id ? entity.name : 'Nouvelle entité'" @close="entity = null">
      <div v-if="entity" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label">Type</label>
            <select v-model="entity.type" class="input" :disabled="Boolean(entity.id)">
              <option v-for="(meta, key) in data.entityTypes" :key="key" :value="key">{{ meta.label }}</option>
            </select>
          </div>
          <div><label class="label">Nom</label><input v-model="entity.name" class="input"></div>
        </div>
        <div><label class="label">Résumé</label><textarea v-model="entity.summary" class="input" rows="3" /></div>
        <div>
          <label class="label">Attributs (JSON) — prix, site, score, secteur…</label>
          <textarea v-model="entityData" class="input font-mono text-xs" rows="6" />
        </div>
      </div>
      <template #footer>
        <button v-if="entity?.id" class="btn btn-ghost mr-auto text-red-500" @click="removeEntity"><Trash2 class="size-4" /> Supprimer</button>
        <button class="btn" @click="entity = null">Annuler</button>
        <button class="btn btn-primary" @click="saveEntity">Enregistrer</button>
      </template>
    </Modal>
  </div>
</template>
