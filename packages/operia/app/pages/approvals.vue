<script setup lang="ts">
import { ArrowRight, BarChart3, Check, CheckCheck, Copy, Play, Sparkles, Square, X } from 'lucide-vue-next'

// Validation humaine : rien ne sort du système sans passer par ici.
const { api, currentId, toast } = useApp()
const { t } = useI18n()

const route = useRoute()
const router = useRouter()
const tab = ref(String(route.query.tab ?? 'pending'))
const data = ref<any>({ items: [], counts: {}, agents: [] })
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

const interactions = (m: any) => (m?.reactions ?? 0) + (m?.comments ?? 0) + (m?.shares ?? 0)

/** Résumé lisible des chiffres saisis. */
function summary(item: any): string {
  const m = item.metrics ?? {}
  if (item.kind === 'email') {
    const parts = [m.replied ? t(`approvals.results.sentiments.${m.sentiment ?? 'neutral'}Reply`) : t('approvals.results.noReply')]
    if (m.meeting) parts.push(t('approvals.results.meetingBooked'))
    return parts.join(' · ')
  }
  if (item.kind === 'page') {
    const parts = [t('approvals.results.search', { clicks: m.clicks ?? 0, impressions: m.impressions ?? 0 })]
    if (m.impressions) parts.push(t('approvals.results.ctr', { rate: formatNumber(((m.clicks ?? 0) / m.impressions) * 100) }))
    if (m.position) parts.push(t('approvals.results.position', { n: formatNumber(m.position) }))
    if (m.sessions) parts.push(t('approvals.results.sessions', { n: m.sessions }))
    if (m.leads) parts.push(t('approvals.results.leads', { n: m.leads }))
    return parts.join(' · ')
  }
  const parts = [t('approvals.results.interactions', { n: interactions(m), reactions: m.reactions ?? 0, comments: m.comments ?? 0, shares: m.shares ?? 0 })]
  if (m.impressions) parts.push(t('approvals.results.rate', { rate: formatNumber((interactions(m) / m.impressions) * 100) }))
  if (m.clicks) parts.push(t('approvals.results.clicks', { n: m.clicks }))
  if (m.leads) parts.push(t('approvals.results.leads', { n: m.leads }))
  return parts.join(' · ')
}

function open(item: any) {
  selected.value = item
  if (route.query.open) router.replace({ query: { ...route.query, open: undefined } })
  draft.value = item.payload?.content ?? ''
  note.value = ''
}

// Point de validation d'une mission : continuer ou arrêter ; la consigne est facultative.
const isCheckpoint = computed(() => selected.value?.type === 'checkpoint')

async function decide(action: 'approve' | 'reject' | 'manual_done') {
  if (action === 'reject' && !isCheckpoint.value && !note.value.trim()) return toast(t('approvals.reasonRequired'), 'error')
  busy.value = true
  try {
    const edited = action === 'approve' && draft.value !== (selected.value.payload?.content ?? '')
    await api(`/approvals/${selected.value.id}/decide`, {
      method: 'POST',
      body: { action, note: note.value, ...(edited ? { payload: { content: draft.value, editedByUser: true } } : {}) },
    })
    toast(isCheckpoint.value ? t(action === 'approve' ? 'approvals.checkpoint.continued' : 'approvals.checkpoint.stopped') : t(`approvals.toast.${action}`), 'success')
    selected.value = null
    await load()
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

async function copy() {
  await navigator.clipboard.writeText(draft.value)
  toast(t('actions.copied'), 'success')
}

onMounted(load)
watch([tab, currentId], load)
useLive(['approval.', 'outcome.'], load)
</script>

<template>
  <div>
    <PageHeader :title="t('approvals.title')" :subtitle="t('approvals.subtitle')" />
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
            <span v-if="item.status === 'measured' && item.source === 'connector'" class="badge !bg-brand-500/10 !text-brand-600 dark:!text-brand-300">{{ t('collect.readBadge') }}</span>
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
            <button class="btn !py-1 text-xs" :class="item.due ? 'btn-primary' : ''" type="button" @click="openMeasure(item)">
              <BarChart3 class="size-3.5" /> {{ item.status === 'measured' ? t('approvals.results.update') : t('approvals.results.record') }}
            </button>
          </div>
        </div>
      </div>
    </template>

    <EmptyState v-else-if="!data.items.length" :title="tab === 'pending' ? t('approvals.emptyPending') : t('approvals.empty')" :text="t('approvals.emptyText')" />

    <div v-if="tab !== 'results'" class="space-y-3">
      <button v-for="item in data.items" :key="item.id" class="card block w-full px-4 py-3 text-start transition hover:border-brand-400" @click="open(item)">
        <div class="flex flex-wrap items-center gap-2">
          <span class="badge">{{ approvalTypeLabel(item.type) }}</span>
          <span v-if="item.payload?.channel" class="badge">{{ item.payload.channel }}</span>
          <StatusBadge :status="item.status" :label="item.status === 'approved' ? t('approvals.toDoManually') : undefined" />
          <span class="muted ms-auto text-xs"><template v-if="item.agentSlug">{{ agentName(item.agentSlug) }} · </template>{{ timeAgo(item.createdAt) }}</span>
        </div>
        <p class="mt-1.5 text-sm font-medium">{{ item.title }}</p>
        <p class="muted line-clamp-2 text-sm">{{ item.summary }}</p>
        <p v-if="item.advice?.status === 'ready'" class="mt-2 flex items-center gap-1.5 text-xs">
          <Sparkles class="size-3.5 shrink-0 text-brand-500" />
          <StatusBadge v-if="item.advice.verdict" :label="t(`assist.advice.verdicts.${item.advice.verdict}`)" :tone="VERDICT_TONES[item.advice.verdict] ?? 'gray'" />
          <span class="muted line-clamp-1" dir="auto">{{ item.advice.summary }}</span>
        </p>
        <p v-else-if="item.advice?.status === 'pending'" class="muted mt-2 flex items-center gap-1.5 text-xs"><span class="lm-pulse is-sm" /> {{ t('assist.advice.pendingShort') }}</p>
      </button>
    </div>

    <Modal :open="Boolean(selected)" size="xl" :title="selected?.title" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <div class="flex flex-wrap gap-2">
          <span class="badge">{{ approvalTypeLabel(selected.type) }}</span>
          <span v-if="selected.payload?.channel" class="badge">{{ t('approvals.channel', { channel: selected.payload.channel }) }}</span>
          <span v-if="selected.payload?.target" class="badge">{{ t('approvals.target', { target: selected.payload.target }) }}</span>
          <span v-if="selected.payload?.next" class="badge">{{ t('approvals.checkpoint.next', { step: selected.payload.next }) }}</span>
          <span v-if="selected.agentSlug" class="badge">{{ t('approvals.preparedBy', { agent: agentName(selected.agentSlug) }) }}</span>
          <StatusBadge :status="selected.status" />
        </div>
        <p class="text-sm" dir="auto">{{ selected.summary }}</p>

        <AdviceCard v-if="selected.status === 'pending' && !isCheckpoint" :id="selected.id" subject="approval" :initial="selected.advice ?? null" @use="useSuggestion" />

        <div v-if="selected.checks?.length">
          <p class="label">{{ t('approvals.checks') }}</p>
          <ul class="space-y-1 text-sm">
            <li v-for="check in selected.checks" :key="check" class="flex items-start gap-2"><Check class="mt-0.5 size-4 shrink-0 text-emerald-500" /> {{ check }}</li>
          </ul>
        </div>

        <div v-if="selected.payload?.execution" class="rounded-lg bg-blue-500/10 px-3 py-2 text-sm text-blue-700 dark:text-blue-300">
          <template v-if="selected.payload.execution.kind === 'mcp'">{{ t('approvals.executionMcp', { connector: selected.payload.execution.connector, tool: selected.payload.execution.tool }) }}</template>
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
          <div class="mb-1 flex items-center justify-between">
            <label class="label !mb-0" for="approval-content">{{ t('approvals.content') }} <span v-if="selected.status === 'pending'">{{ t('approvals.editable') }}</span></label>
            <button class="btn btn-ghost !py-1 text-xs" @click="copy"><Copy class="size-3.5" /> {{ t('actions.copy') }}</button>
          </div>
          <textarea id="approval-content" v-model="draft" class="input font-mono text-[13px] leading-relaxed" rows="12" dir="auto" :readonly="selected.status !== 'pending'" />
        </div>

        <details v-if="selected.payload?.previous">
          <summary class="label cursor-pointer">{{ t('approvals.previous') }}</summary>
          <pre class="mt-1 overflow-x-auto rounded-lg p-3 text-xs whitespace-pre-wrap" dir="auto" style="background: var(--surface-2)">{{ selected.payload.previous }}</pre>
        </details>

        <div v-if="selected.result" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">
          <p class="label">{{ t('components.run.result') }}</p>{{ selected.result }}
        </div>
        <div v-if="selected.note" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">
          <p class="label">{{ t('approvals.note') }}</p>{{ selected.note }}
        </div>

        <div v-if="selected.status === 'pending' || selected.status === 'approved' || selected.status === 'failed'">
          <template v-if="isCheckpoint">
            <label class="label" for="approval-note">{{ t('approvals.checkpoint.noteLabel') }}</label>
            <textarea id="approval-note" v-model="note" class="input" rows="2" dir="auto" :placeholder="t('approvals.checkpoint.notePlaceholder')" />
          </template>
          <template v-else>
            <label class="label" for="approval-note">{{ selected.status === 'pending' ? t('approvals.commentLabel') : t('approvals.linkLabel') }}</label>
            <input id="approval-note" v-model="note" class="input" :placeholder="selected.status === 'pending' ? t('approvals.commentPlaceholder') : t('approvals.linkPlaceholder')">
          </template>
        </div>
      </div>
      <template #footer>
        <template v-if="selected?.status === 'pending' && isCheckpoint">
          <button class="btn" :disabled="busy" @click="decide('reject')"><Square class="size-3.5" /> {{ t('approvals.checkpoint.stop') }}</button>
          <button class="btn btn-primary" :disabled="busy" @click="decide('approve')"><Play class="size-4 rtl:rotate-180" /> {{ t('approvals.checkpoint.continue') }}</button>
        </template>
        <template v-else-if="selected?.status === 'pending'">
          <button class="btn" :disabled="busy" @click="decide('reject')"><X class="size-4" /> {{ t('approvals.reject') }}</button>
          <button class="btn btn-primary" :disabled="busy" @click="decide('approve')"><Check class="size-4" /> {{ t('approvals.approve') }}</button>
        </template>
        <template v-else-if="selected?.status === 'approved' || selected?.status === 'failed'">
          <button v-if="selected.payload?.execution" class="btn" :disabled="busy" @click="release"><Play class="size-4 rtl:rotate-180" /> {{ t('approvals.runNow') }}</button>
          <button class="btn btn-primary" :disabled="busy" @click="decide('manual_done')"><CheckCheck class="size-4" /> {{ t('approvals.markDone') }}</button>
        </template>
        <button v-else class="btn" @click="selected = null">{{ t('actions.close') }}</button>
      </template>
    </Modal>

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
