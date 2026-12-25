<script setup lang="ts">
import { FolderOpen, Github, Globe, Pencil, Plus, RefreshCw, Search, StickyNote, Trash2 } from 'lucide-vue-next'

// Business Memory : le cerveau métier. Documents Markdown par domaine, entités
// structurées, graphe de relations, sources et questions de l'orchestrateur.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()
const route = useRoute()

const tab = ref(String(route.query.tab ?? 'overview'))
watch(() => route.query.tab, (value) => {
  if (value) tab.value = String(value)
})
const data = ref<any>(null)
const graph = ref<any>(null)
const sources = ref<any[]>([])
const questions = ref<any[]>([])

const section = ref('identity')
const editing = ref(false)
const draft = ref('')
const entityType = ref('all')
const entity = ref<any>(null)
const entityPrice = ref('')
const entityData = ref('')
const answers = ref<Record<string, string>>({})
const answering = ref('')
const query = ref('')
const hits = ref<any[] | null>(null)
const searchMode = ref<any>(null)
const searching = ref(false)
const newSource = ref({ type: 'website', uri: '', content: '' })
const scanning = ref(false)

const SOURCE_TYPES = ['website', 'folder', 'github', 'note']
const SOURCE_PLACEHOLDERS: Record<string, string> = { website: 'https://your-site.com', folder: 'C:\\projects\\my-product', github: 'github.com/owner/repository' }
const tabs = computed(() => [
  { id: 'overview', label: t('memory.tabs.overview') },
  { id: 'docs', label: t('memory.tabs.docs') },
  { id: 'entities', label: t('memory.tabs.entities'), count: data.value?.entities.length },
  { id: 'graph', label: t('memory.tabs.graph') },
  { id: 'sources', label: t('memory.tabs.sources'), count: sources.value.length },
  { id: 'questions', label: t('memory.tabs.questions'), count: questions.value.filter(q => q.status === 'open').length },
])
const doc = computed(() => data.value?.docs.find((d: any) => d.id === section.value))
const types = computed(() => [...new Set<string>(data.value?.entities.map((e: any) => e.type) ?? [])])
const entityTypes = computed(() => Object.keys(data.value?.entityTypes ?? {}))
const entities = computed(() => (data.value?.entities ?? []).filter((e: any) => entityType.value === 'all' || e.type === entityType.value))
const SOURCE_ICON: Record<string, any> = { website: Globe, folder: FolderOpen, github: Github, note: StickyNote }

async function load() {
  if (!currentId.value) return
  const [memory, sourceList, questionList] = await Promise.all([api('/memory'), api('/sources'), api('/questions')])
  data.value = memory
  sources.value = sourceList
  questions.value = questionList
  if (tab.value === 'graph') graph.value = await api('/graph')
  focusQuestion()
}

// Question ciblée depuis le panneau de l'orchestrateur (?q=…) : mise en avant.
const focused = ref(String(route.query.q ?? ''))
async function focusQuestion() {
  if (!focused.value || tab.value !== 'questions') return
  await nextTick()
  document.getElementById(`question-${focused.value}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
watch(() => route.query.q, (value) => {
  focused.value = String(value ?? '')
  if (value) tab.value = 'questions'
  focusQuestion()
})

function useSuggestion(question: any, suggestion: string) {
  answers.value = { ...answers.value, [question.id]: suggestion }
  toast(t('assist.advice.answerInserted'), 'info')
  nextTick(() => document.getElementById(`answer-${question.id}`)?.focus())
}

function startEdit() {
  draft.value = doc.value?.content ?? ''
  editing.value = true
}
async function saveDoc() {
  await api(`/memory/docs/${section.value}`, { method: 'PUT', body: { content: draft.value } })
  editing.value = false
  toast(t('memory.docSaved'), 'success')
  await load()
}

function openEntity(item?: any) {
  entity.value = item ? { ...item } : { id: null, type: entityType.value === 'all' ? 'product' : entityType.value, name: '', summary: '', data: {} }
  entityPrice.value = priceText(entity.value.data)
  entityData.value = JSON.stringify(withoutPrice(entity.value.data), null, 2)
}
async function saveEntity() {
  let parsed: Record<string, any>
  try {
    parsed = JSON.parse(entityData.value || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('objet attendu')
  }
  catch {
    return toast(t('memory.invalidJson'), 'error')
  }
  const body = { type: entity.value.type, name: entity.value.name, summary: entity.value.summary, data: hasPriceField(entity.value.type, entity.value.data) ? withPrice(parsed, entity.value.data, entityPrice.value) : parsed }
  if (entity.value.id) await api(`/entities/${entity.value.id}`, { method: 'PATCH', body })
  else await api('/entities', { method: 'POST', body })
  toast(t('memory.entitySaved', { name: body.name }), 'success')
  entity.value = null
  await load()
}
async function removeEntity() {
  if (!(await confirm({ title: t('confirms.entity.title', { name: entity.value.name }), text: t('confirms.entity.text'), label: t('confirms.entity.label'), danger: true }))) return
  await api(`/entities/${entity.value.id}`, { method: 'DELETE' })
  entity.value = null
  await load()
}

async function answer(question: any, skip = false) {
  answering.value = question.id
  try {
    await api(`/questions/${question.id}/answer`, { method: 'POST', body: { answer: skip ? '' : answers.value[question.id] ?? '' } })
    if (!skip) toast(t('memory.answerIntegrated'), 'success')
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
    toast(source.status === 'failed' ? t('memory.sourceFailed', { error: source.error }) : t('memory.sourceScanned'), source.status === 'failed' ? 'error' : 'success')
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
  if (!(await confirm({ title: t('confirms.source.title', { name: source.title || source.uri }), text: t('confirms.source.text'), label: t('confirms.source.label'), danger: true }))) return
  await api(`/sources/${source.id}`, { method: 'DELETE' })
  await load()
}
async function extract() {
  scanning.value = true
  try {
    await api('/discovery/extract', { method: 'POST' })
    toast(t('memory.extracted'), 'success')
    await load()
  }
  finally {
    scanning.value = false
  }
}

async function search() {
  if (!query.value.trim()) {
    hits.value = null
    return
  }
  searching.value = true
  try {
    const [results, status] = await Promise.all([api('/memory/search', { query: { q: query.value } }), api('/memory/index')])
    hits.value = results
    searchMode.value = status
  }
  finally {
    searching.value = false
  }
}

/** Titre d'un résultat : domaine de mémoire (et titre de la partie), « type — nom » pour une entité, sinon son titre. */
function hitTitle(hit: any): string {
  if (hit.kind === 'doc') return hit.title ? `${sectionTitle(hit.ref)} › ${hit.title}` : sectionTitle(hit.ref)
  if (hit.kind === 'entity') return hit.type ? `${entityTypeLabel(hit.type)} — ${hit.name}` : hit.title
  return hit.title
}

/** Ouvre l'élément d'origine d'un résultat. */
function openHit(hit: any) {
  if (hit.kind === 'doc') {
    section.value = hit.ref
    tab.value = 'docs'
  }
  else if (hit.kind === 'entity') {
    const found = data.value?.entities.find((e: any) => e.id === hit.ref)
    if (found) openEntity(found)
  }
  else if (hit.kind === 'source') tab.value = 'sources'
  else if (hit.kind === 'deliverable') navigateTo('/activity')
  else if (hit.kind === 'decision') navigateTo('/journal?tab=decisions')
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
    <PageHeader :title="t('nav.memory')" :subtitle="t('memory.subtitle')">
      <form class="flex gap-2" @submit.prevent="search">
        <input v-model="query" class="input w-56" :placeholder="t('memory.searchPlaceholder')" :aria-label="t('memory.searchPlaceholder')">
        <button class="btn" :aria-label="t('actions.search')"><Search class="size-4" /></button>
      </form>
    </PageHeader>

    <div v-if="hits" class="card mb-5 p-4">
      <div class="mb-2 flex items-center justify-between">
        <p class="text-sm font-semibold">{{ t('memory.results', { n: hits.length, query }) }}</p>
        <button class="btn btn-ghost !py-1 text-xs" @click="hits = null; query = ''">{{ t('actions.close') }}</button>
      </div>
      <p v-if="searchMode" class="muted mb-2 text-xs">
        {{ searchMode.semantic ? t('memory.searchMode.semantic', { label: searchMode.label }) : t('memory.searchMode.keyword') }}
      </p>
      <button v-for="hit in hits" :key="hit.kind + hit.ref + hit.excerpt" type="button" class="row-sep block w-full rounded px-1 py-2 text-start hover:bg-[var(--surface-2)]" @click="openHit(hit)">
        <span class="flex flex-wrap items-center gap-2 text-sm font-medium">
          <span class="badge">{{ t(`searchKinds.${hit.kind}`) }}</span>
          <span dir="auto">{{ hitTitle(hit) }}</span>
          <span class="muted ms-auto text-[11px] font-normal">{{ t(`memory.match.${hit.match}`) }}</span>
        </span>
        <span class="muted mt-0.5 line-clamp-2 text-xs" dir="auto">{{ hit.excerpt }}</span>
      </button>
    </div>

    <Tabs v-model="tab" :tabs="tabs" />

    <!-- Vue d'ensemble -->
    <template v-if="tab === 'overview'">
      <div class="grid gap-5 lg:grid-cols-3">
        <div class="card p-5 text-center">
          <p class="muted text-xs">{{ t('dashboard.completeness') }}</p>
          <p class="mt-2 text-4xl font-semibold" :class="data.completeness.score >= 80 ? 'text-emerald-500' : data.completeness.score >= 50 ? 'text-amber-500' : 'text-red-500'">{{ data.completeness.score }} %</p>
          <p class="muted mt-2 text-xs">{{ t('memory.completenessHint') }}</p>
        </div>
        <div class="card p-4 lg:col-span-2">
          <div v-for="item in data.docs" :key="item.id" class="mb-2.5 last:mb-0">
            <div class="flex items-center justify-between text-xs">
              <button class="font-medium hover:underline" @click="section = item.id; tab = 'docs'">{{ sectionTitle(item.id) }}</button>
              <span class="muted">{{ data.completeness.bySection[item.id] !== undefined ? `${data.completeness.bySection[item.id]} %` : t('memory.free') }}</span>
            </div>
            <div class="mt-1 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)">
              <div class="h-full rounded-full bg-brand-500" :style="{ width: `${data.completeness.bySection[item.id] ?? (item.length ? 100 : 0)}%` }" />
            </div>
          </div>
        </div>
      </div>
      <div class="card mt-5">
        <h2 class="px-4 py-3 text-sm font-semibold">{{ t('memory.mustKnow') }}</h2>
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
          <button v-for="item in data.docs" :key="item.id" class="block w-full rounded-lg px-3 py-2 text-start text-sm" :class="section === item.id ? 'bg-brand-500/10 font-medium' : 'hover:bg-[var(--surface-2)]'" @click="section = item.id; editing = false">
            {{ sectionTitle(item.id) }}
            <span class="muted block text-[11px]">{{ item.length ? t('memory.characters', { n: item.length }) : t('memory.empty') }}</span>
          </button>
        </nav>
        <div class="card p-5 lg:col-span-3">
          <div class="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 class="text-base font-semibold">{{ sectionTitle(section) }}</h2>
              <p class="muted text-xs">{{ t(`sections.${section}.hint`) }} · {{ t('memory.file') }} <code>{{ section }}.md</code></p>
            </div>
            <button v-if="!editing" v-show="can('contributor')" class="btn" @click="startEdit"><Pencil class="size-4" /> {{ t('actions.edit') }}</button>
          </div>
          <template v-if="editing">
            <label class="sr-only" for="memory-doc">{{ sectionTitle(section) }}</label>
            <textarea id="memory-doc" v-model="draft" class="input font-mono text-[13px]" rows="20" dir="auto" placeholder="Markdown…" />
            <div class="mt-3 flex justify-end gap-2">
              <button class="btn" @click="editing = false">{{ t('actions.cancel') }}</button>
              <button class="btn btn-primary" @click="saveDoc">{{ t('actions.save') }}</button>
            </div>
          </template>
          <Md v-else-if="doc?.content.trim()" :source="doc.content" dir="auto" />
          <EmptyState v-else :title="t('memory.emptyDoc')" :text="t('memory.emptyDocText')" />
        </div>
      </div>
    </template>

    <!-- Entités -->
    <template v-else-if="tab === 'entities'">
      <div class="mb-4 flex flex-wrap items-center gap-1.5">
        <button class="btn !py-1 text-xs" :class="entityType === 'all' ? 'btn-primary' : ''" @click="entityType = 'all'">{{ t('activity.all') }}</button>
        <button v-for="type in types" :key="type" class="btn !py-1 text-xs" :class="entityType === type ? 'btn-primary' : ''" @click="entityType = type">{{ entityTypeLabel(type, true) }}</button>
        <button v-if="can('contributor')" class="btn btn-primary ms-auto" @click="openEntity()"><Plus class="size-4" /> {{ t('actions.add') }}</button>
      </div>
      <EmptyState v-if="!entities.length" :title="t('memory.noEntity')" :text="t('memory.noEntityText')" />
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="muted text-xs">
              <th class="px-4 py-2 text-start font-medium">{{ t('memory.columns.type') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('memory.columns.name') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('memory.columns.summary') }}</th>
              <th class="px-4 py-2 text-start font-medium">{{ t('memory.columns.origin') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in entities" :key="item.id" class="row-sep cursor-pointer hover:bg-[var(--surface-2)]" tabindex="0" @click="openEntity(item)" @keydown.enter="openEntity(item)">
              <td class="px-4 py-2"><span class="badge">{{ entityTypeLabel(item.type) }}</span></td>
              <td class="px-4 py-2 font-medium">{{ item.name }}<span v-if="priceText(item.data)" class="muted block text-xs font-normal" dir="auto">{{ priceText(item.data) }}</span></td>
              <td class="muted max-w-md truncate px-4 py-2">{{ item.summary }}</td>
              <td class="muted px-4 py-2 text-xs whitespace-nowrap">{{ originLabel(item.origin) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- Graphe -->
    <template v-else-if="tab === 'graph'">
      <div class="card p-2">
        <GraphView v-if="graph && graph.nodes.length > 1" :nodes="graph.nodes" :edges="graph.edges" @select="selectNode" />
        <EmptyState v-else :title="t('memory.emptyGraph')" :text="t('memory.emptyGraphText')" />
      </div>
      <p class="muted mt-2 text-xs">{{ t('memory.graphLegend') }}</p>
    </template>

    <!-- Sources -->
    <template v-else-if="tab === 'sources'">
      <div v-if="can('contributor')" class="card mb-5 p-4">
        <p class="mb-3 text-sm font-semibold">{{ t('memory.addSource') }}</p>
        <div class="flex flex-wrap items-end gap-2">
          <div>
            <label class="label" for="memory-source-type">{{ t('memory.sourceType') }}</label>
            <select id="memory-source-type" v-model="newSource.type" class="input !w-44">
              <option v-for="type in SOURCE_TYPES.filter(type => type !== 'folder' || can('admin'))" :key="type" :value="type">{{ t(`sourceTypes.${type}`) }}</option>
            </select>
          </div>
          <div class="min-w-64 flex-1">
            <label class="label" for="memory-source-value">{{ t(`sourceFields.${newSource.type}`) }}</label>
            <textarea v-if="newSource.type === 'note'" id="memory-source-value" v-model="newSource.content" class="input" rows="2" dir="auto" :placeholder="t('memory.notePlaceholder')" />
            <input v-else id="memory-source-value" v-model="newSource.uri" class="input" dir="ltr" :placeholder="SOURCE_PLACEHOLDERS[newSource.type]">
          </div>
          <button class="btn btn-primary" :disabled="scanning" @click="addSource">{{ scanning ? t('memory.analysing') : t('memory.analyse') }}</button>
        </div>
        <p class="muted mt-2 text-xs">{{ t('memory.sourcesHint') }}</p>
      </div>
      <div class="space-y-2">
        <div v-for="source in sources" :key="source.id" class="card flex items-start gap-3 p-3">
          <component :is="SOURCE_ICON[source.type]" class="muted mt-0.5 size-4 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ source.title || source.uri }}</p>
            <p class="muted truncate text-xs">{{ source.uri }} · {{ t('memory.characters', { n: formatTokens(source.size) }) }}</p>
            <p v-if="source.error" class="text-xs text-red-500">{{ source.error }}</p>
          </div>
          <StatusBadge :status="source.status" />
          <button v-if="source.type !== 'note'" v-show="can('contributor')" class="btn btn-ghost !p-1.5" :title="t('memory.rescan')" :aria-label="t('memory.rescan')" @click="rescan(source)"><RefreshCw class="size-4" /></button>
          <button v-if="can('contributor')" class="btn btn-ghost !p-1.5" :title="t('actions.remove')" :aria-label="t('actions.remove')" @click="removeSource(source)"><Trash2 class="size-4" /></button>
        </div>
      </div>
      <button v-if="sources.some(s => s.status === 'scanned')" v-show="can('contributor')" class="btn mt-4" :disabled="scanning" @click="extract"><RefreshCw class="size-4" /> {{ t('memory.reextract') }}</button>
    </template>

    <!-- Questions -->
    <template v-else>
      <EmptyState v-if="!questions.length" :title="t('memory.noQuestion')" :text="t('memory.noQuestionText')" />
      <div class="space-y-3">
        <div v-for="question in questions" :id="`question-${question.id}`" :key="question.id" class="card p-4 transition" :class="[question.status !== 'open' ? 'opacity-70' : '', focused === question.id ? 'ring-2 ring-brand-500/40' : '']">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge">{{ sectionTitle(question.topic) }}</span>
            <StatusBadge v-if="question.status !== 'open'" :status="question.status" />
          </div>
          <p class="mt-2 text-sm font-medium">{{ question.question }}</p>
          <p v-if="question.why" class="muted text-xs">{{ question.why }}</p>
          <template v-if="question.status === 'open'">
            <AdviceCard class="mt-3" subject="question" :id="question.id" :initial="question.advice ?? null" @use="useSuggestion(question, $event)" />
            <label class="label mt-3" :for="`answer-${question.id}`">{{ t('memory.yourAnswer') }}</label>
            <textarea :id="`answer-${question.id}`" v-model="answers[question.id]" class="input" rows="2" dir="auto" />
            <div class="mt-2 flex gap-2">
              <button v-if="can('contributor')" class="btn btn-primary" :disabled="answering === question.id || !answers[question.id]?.trim()" @click="answer(question)">{{ answering === question.id ? t('memory.integrating') : t('memory.answer') }}</button>
              <button v-if="can('contributor')" class="btn btn-ghost" @click="answer(question, true)">{{ t('memory.skip') }}</button>
            </div>
          </template>
          <p v-else-if="question.answer" class="mt-2 rounded-lg p-2.5 text-sm" dir="auto" style="background: var(--surface-2)">{{ question.answer }}</p>
        </div>
      </div>
    </template>

    <Modal :open="Boolean(entity)" size="md" :title="entity?.id ? entity.name : t('memory.newEntity')" @close="entity = null">
      <div v-if="entity" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="entity-type">{{ t('memory.columns.type') }}</label>
            <select id="entity-type" v-model="entity.type" class="input" :disabled="Boolean(entity.id)">
              <option v-for="key in entityTypes" :key="key" :value="key">{{ entityTypeLabel(key) }}</option>
            </select>
          </div>
          <div><label class="label" for="entity-name">{{ t('memory.columns.name') }}</label><input id="entity-name" v-model="entity.name" class="input"></div>
        </div>
        <div><label class="label" for="entity-summary">{{ t('memory.columns.summary') }}</label><textarea id="entity-summary" v-model="entity.summary" class="input" rows="3" dir="auto" /></div>
        <div v-if="hasPriceField(entity.type, entity.data)"><label class="label" for="entity-price">{{ t('memory.price') }}</label><input id="entity-price" v-model="entityPrice" class="input" dir="auto" :placeholder="t('memory.pricePlaceholder')"></div>
        <!-- Ce que les agents ont relevé d'autre : utile à relire, rarement à modifier. -->
        <details>
          <summary class="muted cursor-pointer text-xs font-medium">{{ t('memory.attributes') }}</summary>
          <textarea id="entity-data" v-model="entityData" class="input mt-1 font-mono text-xs" rows="6" dir="ltr" :aria-label="t('memory.attributes')" />
        </details>
      </div>
      <template #footer>
        <button v-if="entity?.id" v-show="can('contributor')" class="btn btn-ghost me-auto text-red-500" @click="removeEntity"><Trash2 class="size-4" /> {{ t('actions.delete') }}</button>
        <button class="btn" @click="entity = null">{{ t('actions.cancel') }}</button>
        <button v-if="can('contributor')" class="btn btn-primary" @click="saveEntity">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
  <PageSkeleton v-else />
</template>
