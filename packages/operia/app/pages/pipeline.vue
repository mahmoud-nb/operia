<script setup lang="ts">
import { ArrowRight, ExternalLink, MessageSquare, Plus, Search, Sparkles, Trophy } from 'lucide-vue-next'

// Pipeline commercial : où en est chaque prospect, ce qui convertit, et l'action
// suivante à faire. Les étapes avancent seules sur des faits (email envoyé, réponse
// positive, rendez-vous) ; « Client » et « Perdu » restent des décisions humaines.
const { api, currentId, toast } = useApp()
const { t } = useI18n()

type Stage = 'new' | 'contacted' | 'discussion' | 'customer' | 'lost'
const STAGES: Stage[] = ['new', 'contacted', 'discussion', 'customer', 'lost']
const NEXT: Partial<Record<Stage, Stage>> = { new: 'contacted', contacted: 'discussion', discussion: 'customer' }
const TONES: Record<Stage, string> = {
  new: 'bg-slate-400',
  contacted: 'bg-sky-500',
  discussion: 'bg-amber-500',
  customer: 'bg-emerald-500',
  lost: 'bg-rose-400',
}

const data = ref<any>(null)
const selected = ref<any>(null)
const note = ref('')
const creating = ref<any>(null)
const busy = ref(false)

const prospects = computed<any[]>(() => data.value?.prospects ?? [])
const stats = computed(() => data.value?.stats)
const inStage = (stage: Stage) => prospects.value.filter(p => p.stage === stage)
const active = computed(() => prospects.value.filter(p => !['customer', 'lost'].includes(p.stage)).length)
const percent = (value: number | null | undefined) => (value === null || value === undefined ? '—' : `${Math.round(value * 100)} %`)

// Entonnoir : prospects passés au moins une fois par chaque étape.
const funnel = computed(() => {
  if (!stats.value) return []
  const total = prospects.value.length
  const steps = [
    { id: 'new', value: total },
    { id: 'contacted', value: stats.value.reached.contacted },
    { id: 'discussion', value: stats.value.reached.discussion },
    { id: 'customer', value: stats.value.reached.customer },
  ]
  return steps.map(step => ({ ...step, width: total && step.value ? Math.max(4, Math.round((step.value / total) * 100)) : 0 }))
})

async function load() {
  if (!currentId.value) return
  data.value = await api('/pipeline')
  if (selected.value) selected.value = prospects.value.find(p => p.id === selected.value.id) ?? null
}

function open(prospect: any) {
  selected.value = prospect
  note.value = ''
}

async function move(prospect: any, stage: Stage) {
  busy.value = true
  try {
    await api(`/pipeline/${prospect.id}/stage`, { method: 'POST', body: { stage, note: selected.value?.id === prospect.id ? note.value : '' } })
    note.value = ''
    toast(t('pipeline.moved', { name: prospect.name, stage: t(`pipeline.stages.${stage}`) }), 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}

// Actions guidées : l'orchestrateur prépare le travail, l'utilisateur valide.
async function start(workflow: string, params: Record<string, string>) {
  if (busy.value) return
  busy.value = true
  try {
    const mission = await api(`/workflows/${workflow}/start`, { method: 'POST', body: { params } })
    toast(t('chat.planProposed'), 'success')
    navigateTo(mission?.conversationId ? `/chat?c=${mission.conversationId}` : '/chat')
  }
  finally {
    busy.value = false
  }
}
async function prepareContact(prospect: any) {
  await start('prospect-qualification', { prospect: prospect.name })
}

async function findProspects() {
  await start('client-acquisition', { focus: '' })
}

function ask(prospect: any, kind: 'followUp' | 'meeting' | 'onboarding') {
  navigateTo({ path: '/chat', query: { ask: t(`pipeline.prompts.${kind}`, { name: prospect.name }) } })
}

async function createProspect() {
  const draft = creating.value
  if (!draft.name.trim()) return toast(t('pipeline.nameRequired'), 'error')
  await api('/entities', { method: 'POST', body: { type: 'prospect', name: draft.name.trim(), summary: draft.summary, data: draft.website ? { website: draft.website } : {} } })
  creating.value = null
  await load()
}

/** Le badge « Simulé » suffit : la mention en tête du résumé n'est pas répétée sur la carte. */
const cardSummary = (prospect: any) => (prospect.simulated ? prospect.summary.replace(/^[^.]*\((?:simulation|محاكاة)\)\.\s*/u, '') : prospect.summary)
const sinceLabel = (prospect: any) => timeAgo(prospect.stageAt ?? prospect.createdAt)
const sourceLabel = (source: string) => t(`pipeline.sources.${source}`)
const outcomeLabel = (outcome: any) => {
  if (!outcome) return ''
  if (outcome.status === 'pending' || outcome.status === 'due') return t('pipeline.outcome.pending')
  if (outcome.status === 'skipped') return ''
  const m = outcome.metrics ?? {}
  if (m.meeting) return t('pipeline.outcome.meeting')
  if (m.replied) return t(`pipeline.outcome.replied.${m.sentiment ?? 'neutral'}`)
  return t('pipeline.outcome.noReply')
}

// Prospect désigné par une autre page (?prospect=…).
const route = useRoute()
const router = useRouter()
function openRequested() {
  const prospect = prospects.value.find(p => p.id === route.query.prospect)
  if (!prospect) return
  open(prospect)
  router.replace({ query: {} })
}
watch(() => route.query.prospect, openRequested)
onMounted(async () => {
  await load()
  openRequested()
})
watch(currentId, load)
useLive(['prospect.', 'entity.', 'outcome.', 'simulation.'], load, 500)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.pipeline')" :subtitle="t('pipeline.subtitle')">
      <button v-if="can('contributor')" class="btn" @click="creating = { name: '', website: '', summary: '' }"><Plus class="size-4" /> {{ t('pipeline.add') }}</button>
      <button v-if="can('contributor')" class="btn btn-primary" :disabled="busy" @click="findProspects"><Search class="size-4" /> {{ t('pipeline.find') }}</button>
    </PageHeader>

    <template v-if="data">
      <EmptyState v-if="!prospects.length" :title="t('pipeline.emptyTitle')" :text="t('pipeline.emptyText')">
        <button v-if="can('contributor')" class="btn" @click="creating = { name: '', website: '', summary: '' }"><Plus class="size-4" /> {{ t('pipeline.add') }}</button>
        <button v-if="can('contributor')" class="btn btn-primary" @click="findProspects"><Search class="size-4" /> {{ t('pipeline.find') }}</button>
      </EmptyState>

      <template v-else>
        <!-- Indicateurs : calculés à partir des changements d'étape, jamais saisis à la main -->
        <div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div class="card p-4">
            <p class="muted text-xs">{{ t('pipeline.kpi.active') }}</p>
            <p class="mt-1 text-2xl font-semibold">{{ active }}</p>
            <p class="muted mt-2 text-xs">{{ t('pipeline.kpi.activeHint', { n: stats.counts.new }, stats.counts.new) }}</p>
          </div>
          <div class="card p-4">
            <p class="muted text-xs">{{ t('pipeline.kpi.reply') }}</p>
            <p class="mt-1 text-2xl font-semibold">{{ percent(stats.rates.reply) }}</p>
            <p class="muted mt-2 text-xs">{{ t('pipeline.kpi.replyHint', { replies: stats.reached.discussion, n: stats.reached.contacted }) }}</p>
          </div>
          <div class="card p-4">
            <p class="muted text-xs">{{ t('pipeline.kpi.close') }}</p>
            <p class="mt-1 text-2xl font-semibold">{{ percent(stats.rates.close) }}</p>
            <p class="muted mt-2 text-xs">{{ t('pipeline.kpi.closeHint', { won: stats.reached.customer, n: stats.reached.discussion }, stats.reached.customer) }}</p>
          </div>
          <div class="card p-4">
            <p class="muted text-xs">{{ t('pipeline.kpi.customers') }}</p>
            <p class="mt-1 flex items-center gap-2 text-2xl font-semibold">{{ stats.counts.customer }} <Trophy v-if="stats.counts.customer" class="size-5 text-emerald-500" /></p>
            <p class="muted mt-2 text-xs">{{ stats.daysToCustomer !== null ? t('pipeline.kpi.days', { n: stats.daysToCustomer }, stats.daysToCustomer) : t('pipeline.kpi.noDays') }}</p>
          </div>
        </div>

        <section class="card mt-4 p-4">
          <h2 class="text-sm font-semibold">{{ t('pipeline.funnel') }}</h2>
          <p class="muted text-xs">{{ t('pipeline.funnelHint') }}</p>
          <div class="mt-3 space-y-2">
            <div v-for="step in funnel" :key="step.id" class="flex items-center gap-3 text-sm">
              <span class="w-28 shrink-0 truncate">{{ t(`pipeline.stages.${step.id}`) }}</span>
              <div class="h-5 flex-1 overflow-hidden rounded" style="background: var(--surface-2)">
                <div class="h-full rounded transition-all" :class="TONES[step.id as Stage]" :style="{ width: `${step.width}%` }" />
              </div>
              <span class="w-8 shrink-0 text-end font-medium tabular-nums">{{ step.value }}</span>
            </div>
          </div>
        </section>

        <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <section v-for="stage in STAGES" :key="stage" class="rounded-xl p-3" style="background: var(--surface-2)">
            <div class="mb-3 flex items-center gap-2 px-1">
              <span class="size-2 rounded-full" :class="TONES[stage]" />
              <h2 class="text-sm font-semibold">{{ t(`pipeline.stages.${stage}`) }}</h2>
              <span class="badge ms-auto">{{ inStage(stage).length }}</span>
            </div>
            <p v-if="!inStage(stage).length" class="muted px-1 py-4 text-center text-xs">{{ t(`pipeline.hints.${stage}`) }}</p>
            <div class="space-y-2">
              <div v-for="prospect in inStage(stage)" :key="prospect.id" class="card p-3">
                <button class="block w-full text-start" @click="open(prospect)">
                  <div class="flex items-start gap-2">
                    <p class="flex-1 text-sm font-medium">{{ prospect.name }}</p>
                    <span v-if="prospect.score !== null" class="badge" :class="prospect.score >= 70 ? '!bg-emerald-500/10 !text-emerald-600' : ''">{{ prospect.score }}</span>
                  </div>
                  <p v-if="prospect.summary" class="muted mt-0.5 line-clamp-2 text-xs" dir="auto">{{ cardSummary(prospect) }}</p>
                </button>
                <div class="mt-2 flex flex-wrap items-center gap-1.5">
                  <span class="muted text-xs">{{ sinceLabel(prospect) }}</span>
                  <span v-if="prospect.simulated" class="badge">{{ t('world.simulated') }}</span>
                  <span v-if="outcomeLabel(prospect.outcome)" class="badge">{{ outcomeLabel(prospect.outcome) }}</span>
                  <span class="flex-1" />
                  <button v-if="NEXT[stage]" v-show="can('contributor')" class="btn !px-2 !py-1 text-xs" :disabled="busy" :title="t('pipeline.moveTo', { stage: t(`pipeline.stages.${NEXT[stage]}`) })" @click="move(prospect, NEXT[stage]!)">
                    {{ t(`pipeline.next.${stage}`) }} <ArrowRight class="size-3.5 rtl:rotate-180" />
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
        <p class="muted mt-3 text-xs">{{ t('pipeline.autoHint') }}</p>
      </template>
    </template>

    <Modal :open="Boolean(selected)" size="lg" :title="selected?.name ?? ''" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="badge">{{ t(`pipeline.stages.${selected.stage}`) }}</span>
          <span v-if="selected.score !== null" class="badge">{{ t('pipeline.score', { n: selected.score }) }}</span>
          <span v-if="selected.simulated" class="badge">{{ t('world.simulated') }}</span>
          <span class="muted text-xs">{{ t('pipeline.since', { when: sinceLabel(selected) }) }}</span>
          <a v-if="selected.website" :href="String(selected.website).startsWith('http') ? selected.website : `https://${selected.website}`" target="_blank" rel="noopener" class="ms-auto inline-flex items-center gap-1 text-xs text-brand-600 hover:underline dark:text-brand-300">
            {{ selected.website }} <ExternalLink class="size-3" />
          </a>
        </div>
        <p v-if="selected.summary" class="text-sm">{{ selected.summary }}</p>

        <!-- Action suivante recommandée, selon l'étape -->
        <div class="rounded-lg p-3" style="background: var(--surface-2)">
          <p class="flex items-center gap-1.5 text-sm font-medium"><Sparkles class="size-4 text-brand-500" /> {{ t('pipeline.nextAction') }}</p>
          <p class="muted mt-1 text-xs">{{ t(`pipeline.guide.${selected.stage}`) }}</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button v-if="selected.stage === 'new'" v-show="can('contributor')" class="btn btn-primary !py-1 text-xs" :disabled="busy" @click="prepareContact(selected)"><Sparkles class="size-3.5" /> {{ t('pipeline.actions.prepareContact') }}</button>
            <button v-if="selected.stage === 'contacted'" v-show="can('contributor')" class="btn btn-primary !py-1 text-xs" @click="ask(selected, 'followUp')"><MessageSquare class="size-3.5" /> {{ t('pipeline.actions.followUp') }}</button>
            <button v-if="selected.stage === 'discussion'" v-show="can('contributor')" class="btn btn-primary !py-1 text-xs" @click="ask(selected, 'meeting')"><MessageSquare class="size-3.5" /> {{ t('pipeline.actions.meeting') }}</button>
            <button v-if="selected.stage === 'customer'" v-show="can('contributor')" class="btn btn-primary !py-1 text-xs" @click="ask(selected, 'onboarding')"><MessageSquare class="size-3.5" /> {{ t('pipeline.actions.onboarding') }}</button>
            <NuxtLink v-if="selected.outcome && ['pending', 'due'].includes(selected.outcome.status)" to="/approvals?tab=results" class="btn !py-1 text-xs">{{ t('pipeline.actions.recordResult') }}</NuxtLink>
          </div>
        </div>

        <div>
          <p class="label">{{ t('pipeline.moveLabel') }}</p>
          <div class="flex flex-wrap gap-1.5">
            <button v-if="can('contributor')"
              v-for="stage in STAGES"
              :key="stage"
              class="btn !px-2.5 !py-1 text-xs"
              :class="selected.stage === stage ? 'btn-primary' : ''"
              :disabled="busy || selected.stage === stage"
              @click="move(selected, stage)"
            >
              {{ t(`pipeline.stages.${stage}`) }}
            </button>
          </div>
          <label class="label mt-3" for="stage-note">{{ t('pipeline.note') }}</label>
          <input id="stage-note" v-model="note" class="input" :placeholder="t('pipeline.notePlaceholder')">
        </div>

        <div>
          <p class="label">{{ t('pipeline.history') }}</p>
          <p v-if="!selected.history.length" class="muted text-xs">{{ t('pipeline.noHistory') }}</p>
          <ol class="space-y-2">
            <li v-for="change in selected.history" :key="change.id" class="flex gap-2 text-sm">
              <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="TONES[change.to as Stage] ?? 'bg-slate-400'" />
              <div class="min-w-0 flex-1">
                <p>{{ t(`pipeline.stages.${change.from}`) }} → <span class="font-medium">{{ t(`pipeline.stages.${change.to}`) }}</span></p>
                <p v-if="change.note" class="muted text-xs">{{ change.note }}</p>
              </div>
              <div class="shrink-0 text-end">
                <p class="muted text-xs">{{ formatDay(change.createdAt) }}</p>
                <p class="muted text-[11px]">{{ sourceLabel(change.source) }}</p>
              </div>
            </li>
          </ol>
        </div>
      </div>
    </Modal>

    <Modal :open="Boolean(creating)" size="md" :title="t('pipeline.add')" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div><label class="label" for="prospect-name">{{ t('pipeline.fields.name') }}</label><input id="prospect-name" v-model="creating.name" class="input"></div>
        <div><label class="label" for="prospect-website">{{ t('pipeline.fields.website') }}</label><input id="prospect-website" v-model="creating.website" class="input" placeholder="example.com"></div>
        <div><label class="label" for="prospect-summary">{{ t('pipeline.fields.summary') }}</label><textarea id="prospect-summary" v-model="creating.summary" class="input" rows="3" /></div>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="createProspect">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
</template>
