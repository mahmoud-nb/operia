<script setup lang="ts">
import { ArrowRight, BarChart3, ChevronRight, FastForward, Check, CheckCheck, Copy, PencilLine, Play, Save, Send, Sparkles, Square, Users, X } from 'lucide-vue-next'

// Validation humaine : rien ne sort du système sans passer par ici.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()
const { world, advancing, load: loadWorld, advance } = useWorld()

const route = useRoute()
const router = useRouter()
const tab = ref(String(route.query.tab ?? 'pending'))
const data = ref<any>({ items: [], counts: {}, agents: [], revising: [] })
const selected = ref<any>(null)
const draft = ref('')
const note = ref('')
const busy = ref(false)

// Résultats réels des publications et emails réalisés.
const results = ref<any>({ items: [], counts: {}, agents: [] })
const measuring = ref<any>(null)
const form = ref<Record<string, any>>({})
const formNote = ref('')

const tabs = computed(() => [
  { id: 'pending', label: t('approvals.tabs.pending'), count: data.value.counts.pending ?? 0 },
  { id: 'todo', label: t('approvals.tabs.todo'), count: (data.value.counts.approved ?? 0) + (data.value.counts.failed ?? 0) },
  { id: 'results', label: t('approvals.tabs.results'), count: results.value.counts.due ?? 0 },
  { id: 'history', label: t('approvals.tabs.history') },
])
const agentName = (slug: string) => [...data.value.agents, ...results.value.agents].find((a: any) => a.slug === slug)?.name ?? slug

async function load() {
  if (!currentId.value) return
  // Le compteur de l'onglet « Résultats » reste à jour quel que soit l'onglet affiché.
  const [approvals, outcomes] = await Promise.all([
    tab.value === 'results' ? Promise.resolve(null) : api('/approvals', { query: { status: tab.value } }),
    api('/outcomes'),
  ])
  if (approvals) data.value = approvals
  results.value = outcomes
  if (selected.value) selected.value = data.value.items.find((i: any) => i.id === selected.value.id) ?? selected.value
  openRequested()
}

// Élément ouvert depuis le panneau de l'orchestrateur (?open=…).
function openRequested() {
  const id = String(route.query.open ?? '')
  if (!id || selected.value?.id === id) return
  const item = data.value.items.find((i: any) => i.id === id)
  if (item) open(item)
}
watch(() => route.query, (query) => {
  if (query.tab && String(query.tab) !== tab.value) tab.value = String(query.tab)
  else openRequested()
})

const VERDICT_TONES: Record<string, Tone> = { approve: 'green', edit: 'amber', reject: 'red' }

function useSuggestion(suggestion: string) {
  draft.value = suggestion
  toast(t('assist.advice.inserted'), 'info')
}

/** Résultats à mesurer d'abord (échus en tête), puis mesurés, puis non mesurables. */
const resultItems = computed(() => {
  const rank = (item: any) => (item.due ? 0 : item.status === 'pending' ? 1 : item.status === 'measured' ? 2 : 3)
  return [...results.value.items].sort((a: any, b: any) => rank(a) - rank(b) || new Date(b.measuredAt ?? b.dueAt).getTime() - new Date(a.measuredAt ?? a.dueAt).getTime())
})

const COUNTERS = ['impressions', 'reactions', 'comments', 'shares', 'clicks', 'leads'] as const
/** Page du site : impressions et clics dans la recherche, position moyenne, visites, contacts. */
const PAGE_FIELDS = ['impressions', 'clicks', 'position', 'sessions', 'leads'] as const

function openMeasure(item: any) {
  measuring.value = item
  const metrics = item.metrics ?? {}
  form.value = item.kind === 'email'
    ? { replied: metrics.replied ?? null, sentiment: metrics.sentiment ?? 'neutral', meeting: Boolean(metrics.meeting) }
    : Object.fromEntries((item.kind === 'page' ? PAGE_FIELDS : COUNTERS).map(key => [key, metrics[key] ?? '']))
  formNote.value = item.note ?? ''
}

async function saveMeasure() {
  const kind = measuring.value.kind
  const metrics = kind === 'email'
    ? { replied: form.value.replied, ...(form.value.replied ? { sentiment: form.value.sentiment } : {}), meeting: form.value.replied ? form.value.meeting : false }
    : Object.fromEntries((kind === 'page' ? PAGE_FIELDS : COUNTERS).filter(key => form.value[key] !== '' && form.value[key] != null).map(key => [key, Number(form.value[key])]))
  if (kind === 'email' && form.value.replied == null) return toast(t('approvals.results.replyRequired'), 'error')
  busy.value = true
  try {
    await api(`/outcomes/${measuring.value.id}`, { method: 'POST', body: { metrics, note: formNote.value } })
    toast(t('approvals.results.saved'), 'success')
    measuring.value = null
    await load()
  }
  finally {
    busy.value = false
  }
}

async function skipMeasure() {
  await api(`/outcomes/${measuring.value.id}/skip`, { method: 'POST' })
  toast(t('approvals.results.skippedToast'), 'info')
  measuring.value = null
  await load()
}

/** Résumé lisible des chiffres saisis. Un champ laissé vide est inconnu : il n'est ni affiché, ni compté comme zéro. */
function summary(item: any): string {
  const m = item.metrics ?? {}
  if (item.kind === 'email') {
    const parts = [m.replied ? t(`approvals.results.sentiments.${m.sentiment ?? 'neutral'}Reply`) : t('approvals.results.noReply')]
    if (m.meeting) parts.push(t('approvals.results.meetingBooked'))
    return parts.join(' · ')
  }
  if (item.kind === 'page') {
    const parts = m.clicks != null && m.impressions != null
      ? [t('approvals.results.search', { clicks: m.clicks, impressions: formatNumber(m.impressions) })]
      : [m.impressions != null && t('approvals.results.impressions', { n: formatNumber(m.impressions) }), m.clicks != null && t('approvals.results.clicks', { n: m.clicks })].filter(Boolean) as string[]
    if (m.impressions && m.clicks != null) parts.push(t('approvals.results.ctr', { rate: formatNumber((m.clicks / m.impressions) * 100) }))
    if (m.position) parts.push(t('approvals.results.position', { n: formatNumber(m.position) }))
    if (m.sessions != null) parts.push(t('approvals.results.sessions', { n: m.sessions }))
    if (m.leads != null) parts.push(t('approvals.results.leads', { n: m.leads }))
    return parts.join(' · ')
  }
  const parts: string[] = []
  if (m.leads != null) parts.push(t('approvals.results.leads', { n: m.leads }))
  const engaged = (['reactions', 'comments', 'shares'] as const).filter(key => m[key] != null)
  if (engaged.length) {
    const total = engaged.reduce((sum, key) => sum + m[key], 0)
    parts.push(t('approvals.results.interactions', { n: total, detail: engaged.map(key => t(`approvals.results.engagement.${key}`, { n: m[key] })).join(', ') }))
    if (m.impressions) parts.push(t('approvals.results.rate', { rate: formatNumber((total / m.impressions) * 100) }))
  }
  if (m.impressions != null) parts.push(t('approvals.results.impressions', { n: formatNumber(m.impressions) }))
  if (m.clicks != null) parts.push(t('approvals.results.clicks', { n: m.clicks }))
  return parts.join(' · ')
}

function open(item: any) {
  selected.value = item
  if (route.query.open) router.replace({ query: { ...route.query, open: undefined } })
  draft.value = item.payload?.content ?? ''
  // Correction qui n'a pas abouti, ou demandée par un client : la remarque est déjà là.
  const asked = item.reviews?.find((review: Review) => review.answer === 'changes' && !review.changed)
  asking.value = item.status === 'pending' ? item.note || (item.revisable && asked?.comment) || '' : ''
  note.value = asking.value
}
/** Remarque proposée d'avance : elle sert à demander une correction, pas à commenter un accord. */
const asking = ref('')

// Relecture par un client : le texte envoyé est celui qui est enregistré, retouches comprises.
const links = ref<{ openList: () => Promise<void>, openSend: (ids?: string[]) => Promise<void> } | null>(null)
const edited = computed(() => selected.value?.status === 'pending' && draft.value !== (selected.value.payload?.content ?? ''))
async function saveDraft(silent = false) {
  busy.value = true
  try {
    const { id } = selected.value
    const saved = await api(`/approvals/${id}`, { method: 'PATCH', body: { content: draft.value } })
    if (selected.value?.id === id) selected.value = { ...selected.value, payload: saved.payload }
    if (!silent) toast(t('approvals.review.textSaved'), 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}
async function sendToClient() {
  const { id } = selected.value
  if (edited.value) await saveDraft(true)
  selected.value = null
  await links.value?.openSend([id])
}
/** Valider avant la réponse d'un client, ou malgré sa remarque, se confirme. */
async function goesAhead(): Promise<boolean> {
  const reviews: Review[] = selected.value.reviews ?? []
  const against = reviews.find(review => review.answer === 'changes')
  const silent = reviews.find(review => review.open && !review.answer)
  const review = against ?? silent
  return !review || confirm({ title: t('approvals.review.aheadTitle'), text: t(against ? 'approvals.review.aheadAgainst' : 'approvals.review.aheadSilent', { name: review.recipient }), label: t('approvals.approve') })
}

// Point de validation d'une mission : continuer ou arrêter ; la consigne est facultative.
const isCheckpoint = computed(() => selected.value?.type === 'checkpoint')

// Plusieurs éléments en attente se traitent à la suite, sans revenir à la liste.
const place = computed(() => data.value.items.findIndex((i: any) => i.id === selected.value?.id))
const chained = computed(() => tab.value !== 'results' && tab.value !== 'history' && place.value >= 0 && data.value.items.length > 1)
const sheet = ref<HTMLElement | null>(null)
function openNext(index: number) {
  const item = data.value.items[index % data.value.items.length]
  if (!item) return
  open(item)
  nextTick(() => sheet.value?.parentElement?.scrollTo({ top: 0 }))
}

/** Éléments validés que l'utilisateur publie ou envoie lui-même. */
const manual = computed(() => (tab.value === 'todo' ? data.value.items.filter((i: any) => ['approved', 'failed'].includes(i.status) && !i.payload?.execution) : []))
async function markDone(items: any[]) {
  if (items.length > 1 && !(await confirm({ title: t('approvals.bulk.title', { n: items.length }), text: t('approvals.bulk.confirm'), label: t('approvals.bulk.all') }))) return
  busy.value = true
  try {
    for (const item of items) await api(`/approvals/${item.id}/decide`, { method: 'POST', body: { action: 'manual_done', note: '' } })
    toast(t('approvals.toast.manual_done'), 'success')
  }
  finally {
    busy.value = false
    await Promise.all([load(), loadWorld()])
  }
}
/** Le marché simulé réagit ; le tableau de bord en montre le résultat. */
async function moveOn() {
  if (await advance(7)) await navigateTo('/')
}

const noteField = ref<HTMLTextAreaElement | null>(null)
async function decide(action: 'approve' | 'revise' | 'reject' | 'manual_done') {
  if (['reject', 'revise'].includes(action) && !isCheckpoint.value && !note.value.trim()) {
    noteField.value?.focus()
    return toast(t(action === 'revise' ? 'approvals.correctionRequired' : 'approvals.reasonRequired'), 'error')
  }
  if (action === 'approve' && !(await goesAhead())) return
  busy.value = true
  try {
    if (action === 'revise') {
      await api(`/approvals/${selected.value.id}/revise`, { method: 'POST', body: { note: note.value, ...(edited.value ? { content: draft.value } : {}) } })
    }
    else {
      await api(`/approvals/${selected.value.id}/decide`, {
        method: 'POST',
        body: { action, note: action === 'approve' && note.value === asking.value ? '' : note.value, ...(action === 'approve' && edited.value ? { payload: { content: draft.value, editedByUser: true } } : {}) },
      })
    }
    toast(isCheckpoint.value ? t(action === 'approve' ? 'approvals.checkpoint.continued' : 'approvals.checkpoint.stopped') : t(`approvals.toast.${action}`), 'success')
    const index = chained.value && !isCheckpoint.value ? place.value : -1
    selected.value = null
    await Promise.all([load(), loadWorld()])
    if (index >= 0 && data.value.items.length) openNext(Math.min(index, data.value.items.length - 1))
  }
  finally {
    busy.value = false
  }
}

async function release() {
  busy.value = true
  try {
    const result = await api(`/approvals/${selected.value.id}/release`, { method: 'POST' })
    toast(result.result, result.executed ? 'success' : 'info')
    await load()
  }
  finally {
    busy.value = false
  }
}

async function copy(text = draft.value) {
  await navigator.clipboard.writeText(text)
  toast(t('actions.copied'), 'success')
}

onMounted(load)
watch([tab, currentId], load)
onMounted(loadWorld)
watch(currentId, loadWorld)
useLive(['approval.', 'review.', 'outcome.', 'simulation.', 'advice.'], load)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.approvals')" :subtitle="t('approvals.subtitle')">
      <button v-if="can('manager')" class="btn" @click="links?.openList()"><Users class="size-4" /> {{ t('approvals.review.title') }}</button>
    </PageHeader>
    <Tabs v-model="tab" :tabs="tabs" />

    <!-- Résultats réels des actions -->
    <template v-if="tab === 'results'">
      <p class="muted mb-4 max-w-3xl text-sm">{{ t('approvals.results.intro') }}</p>
      <CollectBar @collected="load" />
      <EmptyState v-if="!resultItems.length" :title="t('approvals.results.empty')" :text="t('approvals.results.emptyText')" />
      <div class="space-y-3">
        <div v-for="item in resultItems" :key="item.id" class="card px-4 py-3" :class="item.status === 'skipped' ? 'opacity-60' : ''">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge">{{ approvalTypeLabel(item.kind) }}</span>
            <span v-if="item.channel" class="badge">{{ item.channel }}</span>
            <StatusBadge v-if="item.due" :label="t('approvals.results.due')" tone="amber" />
            <StatusBadge v-else-if="item.status === 'pending'" :label="t('approvals.results.upcoming', { date: formatDay(item.dueAt) })" tone="gray" />
            <StatusBadge v-else-if="item.status === 'measured'" :label="t('approvals.results.measured', { date: formatDay(item.measuredAt) })" tone="green" />
            <StatusBadge v-else :label="t('approvals.results.skipped')" tone="gray" />
            <span v-if="item.status === 'measured' && item.source === 'simulation'" class="badge">{{ t('world.simulated') }}</span>
            <span v-else-if="item.status === 'measured' && item.source === 'connector'" class="badge !bg-brand-500/10 !text-brand-600 dark:!text-brand-300">{{ t('collect.readBadge') }}</span>
            <span v-else-if="item.status === 'pending' && item.collectAttempts" class="badge">{{ t('collect.attempts', { n: item.collectAttempts }) }}</span>
            <span class="muted ms-auto text-xs">{{ agentName(item.agentSlug) }}<template v-if="item.publishedAt"> · {{ t('approvals.results.done', { date: formatDay(item.publishedAt) }) }}</template></span>
          </div>
          <p class="mt-1.5 text-sm font-medium" dir="auto">{{ item.title }}</p>
          <p v-if="item.target" class="muted text-xs">{{ t('approvals.target', { target: item.target }) }}</p>
          <p v-if="item.kind === 'page' && (item.keyword || item.link)" class="muted text-xs" dir="auto">
            <template v-if="item.keyword">{{ t('approvals.results.keyword', { keyword: item.keyword }) }}</template>
            <template v-if="item.keyword && /^https?:/.test(item.link)"> · </template>
            <a v-if="/^https?:/.test(item.link)" :href="item.link" target="_blank" rel="noopener" class="text-brand-600 hover:underline dark:text-brand-300" dir="ltr">{{ item.link }}</a>
          </p>
          <p v-if="item.status === 'measured'" class="mt-1 text-sm">{{ summary(item) }}</p>
          <p v-if="item.note" class="muted text-xs" dir="auto">{{ item.note }}</p>
          <div v-if="item.status !== 'skipped'" class="mt-2">
            <button v-if="can('contributor')" class="btn !py-1 text-xs" :class="item.due ? 'btn-primary' : ''" type="button" @click="openMeasure(item)">
              <BarChart3 class="size-3.5" /> {{ item.status === 'measured' ? t('approvals.results.update') : t('approvals.results.record') }}
            </button>
          </div>
        </div>
      </div>
    </template>

    <EmptyState v-else-if="!data.items.length && tab === 'todo' && world?.enabled && world.waiting" :title="t('approvals.sent.title')" :text="t('approvals.sent.text', { n: world.waiting })">
      <button v-if="can('contributor')" class="btn btn-primary" :disabled="advancing" @click="moveOn"><FastForward class="size-4 rtl:rotate-180" /> {{ t('guide.steps.time.action') }}</button>
    </EmptyState>
    <EmptyState v-else-if="!data.items.length && !(tab === 'pending' && data.revising?.length)" :title="tab === 'pending' ? t('approvals.emptyPending') : t('approvals.empty')" :text="t('approvals.emptyText')">
      <button v-if="tab === 'pending' && tabs[1]?.count" class="btn btn-primary" @click="tab = 'todo'">{{ t('approvals.seeTodo', { n: tabs[1].count }) }} <ArrowRight class="size-4 rtl:rotate-180" /></button>
    </EmptyState>

    <div v-if="manual.length" class="mb-4 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm" style="background: var(--surface-2)">
      <p class="min-w-0 flex-1 basis-64">{{ world?.enabled ? t('approvals.bulk.simulated') : t('approvals.bulk.text') }}</p>
      <button v-if="manual.length > 1" v-show="can('manager')" class="btn btn-primary" :disabled="busy" @click="markDone(manual)"><CheckCheck class="size-4" /> {{ t('approvals.bulk.all') }}</button>
    </div>

    <!-- Corrections en cours : la nouvelle version remplacera cette ligne -->
    <div v-if="tab === 'pending' && data.revising?.length" class="mb-3 space-y-3" aria-live="polite">
      <div v-for="item in data.revising" :key="item.id" class="card px-4 py-3">
        <p class="flex flex-wrap items-center gap-2 text-xs">
          <span class="badge">{{ approvalTypeLabel(item.type) }}</span>
          <span class="flex items-center gap-1.5"><span class="lm-pulse is-sm" /> {{ t('approvals.revising', { agent: agentName(item.agentSlug) }) }}</span>
        </p>
        <p class="mt-1.5 text-sm font-medium" dir="auto">{{ item.title }}</p>
        <p class="muted line-clamp-2 text-xs" dir="auto">{{ t('approvals.correctionAsked', { note: item.note }) }}</p>
      </div>
    </div>

    <div v-if="tab !== 'results'" class="space-y-3">
      <article v-for="item in data.items" :key="item.id" class="card transition hover:border-brand-400">
      <button class="block w-full rounded-xl px-4 py-3 text-start" @click="open(item)">
        <div class="flex flex-wrap items-center gap-2">
          <span class="badge">{{ approvalTypeLabel(item.type) }}</span>
          <span v-if="item.payload?.channel && item.type !== 'email'" class="badge">{{ item.payload.channel }}</span>
          <StatusBadge :status="item.status" :label="item.status === 'approved' ? t('approvals.toDoManually') : undefined" />
          <span v-if="item.payload?.version" class="badge">{{ t('approvals.version', { n: item.payload.version }) }}</span>
          <ReviewBadges :reviews="item.reviews" :pending="item.status === 'pending'" />
          <span class="muted ms-auto text-xs"><template v-if="item.agentSlug">{{ agentName(item.agentSlug) }} · </template><template v-if="item.decidedBy">{{ t('approvals.decidedBy', { name: originLabel(item.decidedBy) }) }} · </template>{{ timeAgo(item.createdAt) }}</span>
        </div>
        <p class="mt-1.5 text-sm font-medium">{{ item.title }}</p>
        <p class="muted line-clamp-2 text-sm">{{ item.summary }}</p>
        <p v-if="item.status === 'pending' && item.result" class="mt-1 text-xs text-amber-700 dark:text-amber-400" dir="auto">{{ item.result }}</p>
        <p v-if="item.advice?.status === 'ready'" class="mt-2 flex items-center gap-1.5 text-xs">
          <Sparkles class="size-3.5 shrink-0 text-brand-500" />
          <StatusBadge v-if="item.advice.verdict" :label="t(`assist.advice.verdicts.${item.advice.verdict}`)" :tone="VERDICT_TONES[item.advice.verdict] ?? 'gray'" />
          <span class="muted line-clamp-1" dir="auto">{{ item.advice.summary }}</span>
        </p>
        <p v-else-if="item.advice?.status === 'pending'" class="muted mt-2 flex items-center gap-1.5 text-xs"><span class="lm-pulse is-sm" /> {{ t('assist.advice.pendingShort') }}</p>
      </button>
      <div v-if="manual.includes(item)" class="row-sep flex flex-wrap justify-end gap-2 px-4 py-2">
        <button class="btn btn-ghost" @click="copy(item.payload?.content ?? '')"><Copy class="size-4" /> {{ t('actions.copy') }}</button>
        <button v-if="can('manager')" class="btn" :disabled="busy" @click="markDone([item])"><CheckCheck class="size-4" /> {{ t('approvals.markDone') }}</button>
      </div>
      </article>
    </div>

    <Modal :open="Boolean(selected)" size="xl" :title="selected?.title" @close="selected = null">
      <div v-if="selected" ref="sheet" class="space-y-4">
        <div class="flex flex-wrap gap-2">
          <span class="badge">{{ approvalTypeLabel(selected.type) }}</span>
          <span v-if="selected.payload?.channel" class="badge">{{ t('approvals.channel', { channel: selected.payload.channel }) }}</span>
          <span v-if="selected.payload?.target" class="badge">{{ t('approvals.target', { target: selected.payload.target }) }}</span>
          <span v-if="selected.payload?.next" class="badge">{{ t('approvals.checkpoint.next', { step: selected.payload.next }) }}</span>
          <span v-if="selected.agentSlug" class="badge">{{ t('approvals.preparedBy', { agent: agentName(selected.agentSlug) }) }}</span>
          <span v-if="selected.payload?.version" class="badge">{{ t('approvals.version', { n: selected.payload.version }) }}</span>
          <StatusBadge :status="selected.status" />
          <ReviewBadges v-if="selected.status === 'pending'" :reviews="selected.reviews?.filter((review: Review) => !review.answer)" pending />
        </div>
        <ReviewAnswers :reviews="selected.reviews ?? []" :pending="selected.status === 'pending'" :draft="selected.status === 'pending' ? draft : selected.payload?.content ?? ''" @restore="draft = $event" />
        <p v-if="selected.status === 'pending' && selected.result" class="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300" dir="auto">{{ selected.result }}</p>
        <div v-if="selected.payload?.correction" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">
          <p dir="auto">{{ t('approvals.correctionAsked', { note: selected.payload.correction }) }}</p>
          <p class="muted mt-1" dir="auto">{{ selected.summary }}</p>
        </div>
        <p v-else class="text-sm" dir="auto">{{ selected.summary }}</p>

        <AdviceCard v-if="selected.status === 'pending' && !isCheckpoint" :id="selected.id" subject="approval" :initial="selected.advice ?? null" @use="useSuggestion" />

        <div v-if="selected.checks?.length">
          <p class="label">{{ t('approvals.checks') }}</p>
          <ul class="space-y-1 text-sm">
            <li v-for="check in selected.checks" :key="check" class="flex items-start gap-2"><Check class="mt-0.5 size-4 shrink-0 text-emerald-500" /> {{ check }}</li>
          </ul>
        </div>

        <div v-if="selected.payload?.execution" class="rounded-lg bg-blue-500/10 px-3 py-2 text-sm text-blue-700 dark:text-blue-300">
          <template v-if="selected.payload.execution.kind === 'mcp'">{{ t('approvals.executionMcp', { connector: selected.payload.execution.connector, tool: selected.payload.execution.tool }) }}</template>
          <template v-else-if="selected.payload.execution.kind === 'simulated_deal'">{{ t('world.dealHint') }}</template>
          <template v-else>{{ t('approvals.executionSystem') }}</template>
        </div>

        <!-- Point de validation : livrables obtenus jusqu'ici, en lecture -->
        <div v-if="isCheckpoint">
          <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p class="label !mb-0">{{ t('approvals.checkpoint.deliverables') }}</p>
            <NuxtLink v-if="selected.payload?.conversationId" :to="`/chat?c=${selected.payload.conversationId}`" class="flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">{{ t('approvals.checkpoint.openMission') }} <ArrowRight class="size-3.5 rtl:rotate-180" /></NuxtLink>
          </div>
          <div class="max-h-[45vh] overflow-y-auto rounded-lg p-3" style="background: var(--surface-2)"><Md :source="selected.payload?.content ?? ''" dir="auto" /></div>
        </div>

        <div v-else>
          <div class="mb-1 flex flex-wrap items-center gap-1">
            <label class="label !mb-0 me-auto" for="approval-content">{{ t('approvals.content') }} <span v-if="selected.status === 'pending' && can('contributor')">{{ t('approvals.editable') }}</span></label>
            <button v-if="edited && !selected.payload?.execution && selected.type !== 'system' && can('contributor')" class="btn btn-ghost !py-1 text-xs" :disabled="busy || !draft.trim()" @click="saveDraft()"><Save class="size-3.5" /> {{ t('approvals.review.saveText') }}</button>
            <button v-if="selected.reviewable && can('manager')" class="btn btn-ghost !py-1 text-xs" :disabled="busy || !draft.trim()" @click="sendToClient"><Send class="size-3.5 rtl:-scale-x-100" /> {{ t(selected.reviews.some((review: Review) => review.open) ? 'approvals.review.showLink' : 'approvals.review.send') }}</button>
            <button class="btn btn-ghost !py-1 text-xs" @click="copy()"><Copy class="size-3.5" /> {{ t('actions.copy') }}</button>
          </div>
          <textarea id="approval-content" v-model="draft" class="input leading-relaxed" :class="['system', 'tool', 'crm'].includes(selected.type) ? 'font-mono text-[13px]' : 'text-sm'" rows="12" dir="auto" :readonly="selected.status !== 'pending' || !can('contributor')" />
        </div>

        <details v-if="selected.payload?.previous">
          <summary class="label cursor-pointer">{{ t(selected.payload.revisionOf ? 'approvals.previousVersion' : 'approvals.previous') }}</summary>
          <pre class="mt-1 overflow-x-auto rounded-lg p-3 text-xs whitespace-pre-wrap" dir="auto" style="background: var(--surface-2)">{{ selected.payload.previous }}</pre>
        </details>

        <div v-if="selected.result && selected.status !== 'pending'" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">
          <p class="label">{{ t('components.run.result') }}</p>{{ selected.result }}
        </div>
        <div v-if="selected.note && selected.status !== 'pending'" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">
          <p class="label">{{ t('approvals.note') }}</p>{{ selected.note }}
        </div>

        <ReadOnlyNotice v-if="selected.status === 'pending'" role="manager" class="!mb-0" />
        <p v-if="selected.decidedBy" class="muted text-xs">{{ t(selected.status === 'rejected' ? 'approvals.rejectedBy' : selected.status === 'revised' ? 'approvals.revisedBy' : 'approvals.approvedBy', { name: originLabel(selected.decidedBy) }) }}</p>
        <div v-if="can(selected.status === 'pending' ? 'contributor' : 'manager') && ['pending', 'approved', 'failed'].includes(selected.status)">
          <template v-if="isCheckpoint">
            <label class="label" for="approval-note">{{ t('approvals.checkpoint.noteLabel') }}</label>
            <textarea id="approval-note" v-model="note" class="input" rows="2" dir="auto" :placeholder="t('approvals.checkpoint.notePlaceholder')" />
          </template>
          <template v-else-if="selected.status === 'pending'">
            <label class="label" for="approval-note">{{ t(selected.revisable ? 'approvals.correctionLabel' : 'approvals.commentLabel') }}</label>
            <textarea id="approval-note" ref="noteField" v-model="note" class="input" rows="2" dir="auto" :placeholder="t('approvals.commentPlaceholder')" />
          </template>
          <template v-else>
            <label class="label" for="approval-note">{{ t('approvals.linkLabel') }}</label>
            <input id="approval-note" v-model="note" class="input" :placeholder="t('approvals.linkPlaceholder')">
          </template>
        </div>
      </div>
      <template #footer>
        <div v-if="chained" class="me-auto flex items-center gap-1">
          <span class="muted text-xs tabular-nums">{{ t('approvals.position', { n: place + 1, total: data.items.length }) }}</span>
          <button class="btn btn-ghost btn-icon" :disabled="busy" :aria-label="t('approvals.nextItem')" :title="t('approvals.nextItem')" @click="openNext(place + 1)"><ChevronRight class="size-4 rtl:rotate-180" /></button>
        </div>
        <template v-if="selected?.status === 'pending' && isCheckpoint">
          <button v-if="can('manager')" class="btn" :disabled="busy" @click="decide('reject')"><Square class="size-3.5" /> {{ t('approvals.checkpoint.stop') }}</button>
          <button v-if="can('manager')" class="btn btn-primary" :disabled="busy" @click="decide('approve')"><Play class="size-4 rtl:rotate-180" /> {{ t('approvals.checkpoint.continue') }}</button>
        </template>
        <template v-else-if="selected?.status === 'pending'">
          <button v-if="can('manager')" class="btn" :disabled="busy" @click="decide('reject')"><X class="size-4" /> {{ t('approvals.reject') }}</button>
          <button v-if="selected.revisable" v-show="can('contributor')" class="btn" :disabled="busy" @click="decide('revise')"><PencilLine class="size-4" /> {{ t('approvals.revise') }}</button>
          <button v-if="can('manager')" class="btn btn-primary" :disabled="busy" @click="decide('approve')"><Check class="size-4" /> {{ t('approvals.approve') }}</button>
        </template>
        <template v-else-if="selected?.status === 'approved' || selected?.status === 'failed'">
          <button v-if="selected.payload?.execution" v-show="can('manager')" class="btn" :disabled="busy" @click="release"><Play class="size-4 rtl:rotate-180" /> {{ t('approvals.runNow') }}</button>
          <button v-if="can('manager')" class="btn btn-primary" :disabled="busy" @click="decide('manual_done')"><CheckCheck class="size-4" /> {{ t('approvals.markDone') }}</button>
        </template>
        <button v-else class="btn" @click="selected = null">{{ t('actions.close') }}</button>
      </template>
    </Modal>

    <ReviewLinks ref="links" @changed="load" />

    <!-- Saisie des résultats -->
    <Modal :open="Boolean(measuring)" size="lg" :title="t('approvals.results.formTitle')" @close="measuring = null">
      <div v-if="measuring" class="space-y-4">
        <div>
          <p class="text-sm font-medium" dir="auto">{{ measuring.title }}</p>
          <p class="muted text-xs">{{ approvalTypeLabel(measuring.kind) }}<template v-if="measuring.channel"> · {{ measuring.channel }}</template><template v-if="measuring.target"> · {{ measuring.target }}</template></p>
          <p v-if="measuring.link" class="muted mt-1 break-all text-xs" dir="auto">{{ measuring.link }}</p>
        </div>
        <details v-if="measuring.excerpt">
          <summary class="label cursor-pointer">{{ t('approvals.content') }}</summary>
          <p class="mt-1 whitespace-pre-wrap rounded-lg p-3 text-xs" dir="auto" style="background: var(--surface-2)">{{ measuring.excerpt }}</p>
        </details>

        <template v-if="measuring.kind === 'email'">
          <fieldset>
            <legend class="label">{{ t('approvals.results.fields.replied') }}</legend>
            <div class="flex gap-4 text-sm">
              <label class="flex items-center gap-2"><input v-model="form.replied" type="radio" :value="true" name="replied"> {{ t('approvals.results.yes') }}</label>
              <label class="flex items-center gap-2"><input v-model="form.replied" type="radio" :value="false" name="replied"> {{ t('approvals.results.no') }}</label>
            </div>
          </fieldset>
          <div v-if="form.replied" class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="label" for="result-sentiment">{{ t('approvals.results.fields.sentiment') }}</label>
              <select id="result-sentiment" v-model="form.sentiment" class="input">
                <option v-for="value in ['positive', 'neutral', 'negative']" :key="value" :value="value">{{ t(`approvals.results.sentiments.${value}`) }}</option>
              </select>
            </div>
            <label class="flex items-center gap-2 self-end pb-2 text-sm"><input v-model="form.meeting" type="checkbox"> {{ t('approvals.results.fields.meeting') }}</label>
          </div>
          <p class="muted text-xs">{{ t('approvals.results.emailHint') }}</p>
        </template>

        <template v-else-if="measuring?.kind === 'page'">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div v-for="key in PAGE_FIELDS" :key="key">
              <label class="label" :for="`result-${key}`">{{ t(`approvals.results.pageFields.${key}`) }}</label>
              <input :id="`result-${key}`" v-model="form[key]" type="number" min="0" :step="key === 'position' ? '0.1' : '1'" class="input">
            </div>
          </div>
          <p class="muted text-xs">{{ t('approvals.results.pageHint') }}</p>
        </template>

        <template v-else>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div v-for="key in COUNTERS" :key="key">
              <label class="label" :for="`result-${key}`">{{ t(`approvals.results.fields.${key}`) }}</label>
              <input :id="`result-${key}`" v-model="form[key]" type="number" min="0" step="1" class="input">
            </div>
          </div>
          <p class="muted text-xs">{{ t('approvals.results.publicationHint') }}</p>
        </template>

        <div>
          <label class="label" for="result-note">{{ t('approvals.results.fields.note') }}</label>
          <input id="result-note" v-model="formNote" class="input" :placeholder="t('approvals.results.notePlaceholder')">
        </div>
      </div>
      <template #footer>
        <button v-if="measuring?.status === 'pending'" class="btn btn-ghost me-auto" :disabled="busy" @click="skipMeasure">{{ t('approvals.results.skip') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="saveMeasure"><Check class="size-4" /> {{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
</template>
