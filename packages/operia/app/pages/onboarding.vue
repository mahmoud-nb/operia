<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, FlaskConical, FolderOpen, Github, Globe, Plus, StickyNote, Trash2 } from 'lucide-vue-next'
import { DEFAULT_LOCALE, LOCALES, applyLocale, currentLocale, type LocaleCode } from '~/i18n'

// Parcours d'initialisation : identité → découverte → questions ciblées →
// validation → configuration des agents → activation.
const { api, state, business, refresh, select, toast, setLocale } = useApp()
const { t, locale } = useI18n()
const { full } = useLicense()
const route = useRoute()

const STEPS = computed(() => ['identity', 'discovery', 'questions', 'validation', 'agents', 'activation'].map(id => t(`onboarding.steps.${id}`)))
const step = ref(0)
// Première utilisation : choix de la langue avant la création du premier business.
const choosingLanguage = ref(false)
const pickedLocale = ref<LocaleCode>(DEFAULT_LOCALE)
const busy = ref(false)
const busyLabel = ref('')

// 1 — Identité. La langue de travail du business est proposée d'après celle de l'interface.
const identity = ref({ name: '', tagline: '', activity: '', mission: '', vision: '', values: '', country: '', language: locale.value, website: '', template: '' })
const templates = ref<any[]>([])
const suggested = ref('generic')
const more = ref(false)
const BUSINESS_LANGUAGES = ['en', 'fr', 'ar', 'es', 'de']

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

// 6 — Activation
const plan = ref<any>(null)
const agents = ref<any[]>([])

const SOURCE_TYPES = ['website', 'folder', 'github', 'note']
const SOURCE_ICON: Record<string, any> = { website: Globe, folder: FolderOpen, github: Github, note: StickyNote }
const SOURCE_PLACEHOLDERS: Record<string, string> = { website: 'https://your-site.com', folder: 'C:\\projects\\my-product', github: 'github.com/owner/repository' }
const HORIZONS = ['now', 'next', 'later']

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
const departmentIds = computed(() => Object.keys(config.value?.departments ?? {})
  .filter(id => id !== 'orchestrator' && config.value.agents.some((a: any) => a.department === id)))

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
  }
  if (step.value === 5 && !plan.value) {
    agents.value = (await api('/agents')).agents.filter((a: any) => a.enabled && a.slug !== 'orchestrator')
    await propose()
  }
}

/** Revenir sur une étape déjà faite, ou passer à la suivante : on repart du haut de la page. */
async function goTo(index: number) {
  step.value = index
  await loadStep()
}
watch(step, () => document.getElementById('main')?.scrollTo({ top: 0 }))

/** Business de démonstration : quatre semaines d'activité simulée, prêtes à explorer. */
async function createDemo() {
  const created = await run(t('onboarding.demo.busy'), () => api('/simulation/demo', { method: 'POST', body: { language: locale.value } }))
  if (!created) return
  await refresh()
  select(created.id)
  toast(t('onboarding.demo.ready'), 'success')
  navigateTo('/')
}

function pickLocale(code: LocaleCode) {
  pickedLocale.value = code
  applyLocale(code)
}

async function confirmLocale() {
  await setLocale(pickedLocale.value)
  identity.value.language = pickedLocale.value
  choosingLanguage.value = false
  // Les templates sont servis dans la langue de l'interface, désormais enregistrée.
  await loadTemplates()
}

async function init() {
  if (!state.value?.localeChosen && !state.value?.businesses.length) {
    pickedLocale.value = currentLocale()
    choosingLanguage.value = true
  }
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
  if (!identity.value.name.trim()) return toast(t('onboarding.nameRequired'), 'error')
  const created = await run(t('onboarding.busy.creating'), () => api('/businesses', { method: 'POST', body: identity.value }))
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
  const source = await run(t('onboarding.busy.reading'), () => api('/sources', { method: 'POST', body: newSource.value }))
  if (!source) return
  if (source.status === 'failed') toast(t('memory.sourceFailed', { error: source.error }), 'error')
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
  const done = await run(t('onboarding.busy.extracting'), async () => {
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
  await run(t('onboarding.busy.integrating'), () => api(`/questions/${question.id}/answer`, { method: 'POST', body: { answer: skip ? '' : answers.value[question.id] ?? '' } }))
  await loadStep()
}

// ── 4
async function validate() {
  await run(t('onboarding.busy.validating'), () => api('/business/status', { method: 'POST', body: { status: 'configuration' } }))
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
  if (!enabled.value.length) return toast(t('onboarding.agentRequired'), 'error')
  const done = await run(t('onboarding.busy.configuring'), () => api('/onboarding/configure', { method: 'POST', body: { agents: enabled.value } }))
  if (!done) return
  plan.value = null
  step.value = 5
  await loadStep()
}

// ── 6
async function propose() {
  const proposal = await run(t('onboarding.busy.proposing'), () => api('/onboarding/propose', { method: 'POST' })) ?? null
  if (proposal) for (const item of proposal.roadmap) item.dueDate ||= defaultDue(item.horizon)
  plan.value = proposal
}
async function activate() {
  const done = await run(t('onboarding.busy.activating'), () => api('/onboarding/activate', { method: 'POST', body: plan.value }))
  if (!done) return
  await refresh()
  toast(t('onboarding.activated'), 'success')
  navigateTo('/')
}

let activityTimer: ReturnType<typeof setTimeout> | undefined
watch(() => identity.value.activity, () => {
  clearTimeout(activityTimer)
  activityTimer = setTimeout(loadTemplates, 500)
})
// Noms et descriptions des templates suivent la langue de l'interface.
watch(locale, () => {
  if (step.value === 0) loadTemplates()
})
onMounted(init)
watch(() => route.query.new, init)
</script>

<template>
  <!-- Première utilisation : choix de la langue de l'interface -->
  <div v-if="choosingLanguage" class="mx-auto max-w-2xl py-8">
    <div class="mb-6 text-center">
      <h1 class="text-2xl font-semibold tracking-tight">{{ t('onboarding.language.title') }}</h1>
      <p class="muted mt-1 text-sm">{{ t('onboarding.language.hint') }}</p>
    </div>
    <section class="card p-6">
      <div class="grid gap-3 sm:grid-cols-3" role="radiogroup" :aria-label="t('onboarding.language.title')">
        <button
          v-for="item in LOCALES"
          :key="item.code"
          type="button"
          role="radio"
          :aria-checked="pickedLocale === item.code"
          :aria-label="item.name"
          class="flex flex-col items-center gap-1 rounded-lg border px-4 py-5 text-center transition"
          :class="pickedLocale === item.code ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'"
          @click="pickLocale(item.code)"
        >
          <span class="text-lg font-semibold" :lang="item.code" :dir="item.dir">{{ item.name }}</span>
          <Check v-if="pickedLocale === item.code" class="size-4 text-brand-600" />
        </button>
      </div>
      <div class="mt-6 flex justify-end">
        <button type="button" class="btn btn-primary" @click="confirmLocale">
          {{ t('onboarding.language.continue') }} <ArrowRight class="size-4 rtl:rotate-180" />
        </button>
      </div>
    </section>
  </div>

  <div v-else class="mx-auto max-w-4xl">
    <div class="mb-6 text-center">
      <h1 class="text-2xl font-semibold tracking-tight">{{ step === 0 ? t('nav.newBusiness') : business?.name }}</h1>
      <p class="muted mt-1 text-sm">{{ t('onboarding.intro') }}</p>
    </div>

    <ol class="mb-2 flex items-center justify-center gap-1 text-xs sm:mb-8">
      <li v-for="(label, index) in STEPS" :key="label" class="flex items-center gap-1" :aria-current="index === step ? 'step' : undefined">
        <!-- Une étape déjà faite se rouvre d'un clic (l'identité se modifie ensuite dans les réglages). -->
        <component :is="index > 0 && index < step ? 'button' : 'span'" class="flex min-h-10 items-center gap-1.5 rounded-lg px-1" :class="index > 0 && index < step ? 'hover:bg-[var(--surface-2)]' : ''" :disabled="busy" :aria-label="label" @click="index > 0 && index < step && goTo(index)">
          <span class="flex size-6 items-center justify-center rounded-full font-semibold" :class="index < step ? 'bg-emerald-600 text-white' : index === step ? 'bg-brand-600 text-white' : 'bg-[var(--surface-2)] text-[var(--muted)]'">
            <Check v-if="index < step" class="size-3.5" /><span v-else>{{ index + 1 }}</span>
          </span>
          <span class="hidden sm:inline" :class="index === step ? 'font-semibold' : 'muted'">{{ label }}</span>
        </component>
        <span v-if="index < STEPS.length - 1" class="h-px w-3 sm:w-6" style="background: var(--border)" />
      </li>
    </ol>
    <p class="mb-6 text-center text-sm font-medium sm:hidden">{{ t('onboarding.stepOf', { n: step + 1, total: STEPS.length, label: STEPS[step] }) }}</p>

    <div v-if="busy" class="sticky top-3 z-20 mb-4 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm" style="background: var(--overlay); border-color: var(--border); box-shadow: var(--shadow-pop)" role="status">
      <span class="lm-pulse" /> {{ busyLabel }}
    </div>

    <!-- Essayer sans rien saisir -->
    <section v-if="step === 0 && state?.simulation" class="card mb-4 flex flex-wrap items-center gap-4 p-4 sm:px-6">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300"><FlaskConical class="size-5" /></span>
      <div class="min-w-0 flex-1 basis-64">
        <p class="text-sm font-semibold">{{ t('onboarding.demo.title') }}</p>
        <p class="muted text-sm">{{ t('onboarding.demo.text') }}</p>
      </div>
      <button class="btn min-h-10" :disabled="busy" @click="createDemo">{{ t('onboarding.demo.start') }}</button>
    </section>

    <!-- Plus aucun business couvert par la licence -->
    <p v-if="step === 0 && full" class="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-amber-500/10 px-4 py-2.5 text-sm" role="status">
      {{ t('license.full') }} <NuxtLink v-if="can('admin')" to="/settings?tab=license" class="font-medium underline">{{ t('license.open') }}</NuxtLink>
    </p>

    <!-- 1 — Identité -->
    <section v-if="step === 0" class="card space-y-4 p-6">
      <div class="grid gap-4 sm:grid-cols-2">
        <div><label class="label" for="business-name">{{ t('onboarding.fields.name') }}</label><input id="business-name" v-model="identity.name" class="input" :placeholder="t('onboarding.placeholders.name')" autofocus></div>
        <div><label class="label" for="business-website">{{ t('settings.fields.website') }}</label><input id="business-website" v-model="identity.website" class="input" dir="ltr" placeholder="https://…"></div>
      </div>
      <div>
        <label class="label" for="business-activity">{{ t('onboarding.fields.activity') }}</label>
        <textarea id="business-activity" v-model="identity.activity" class="input" rows="3" dir="auto" :placeholder="t('onboarding.placeholders.activity')" />
      </div>
      <div><label class="label" for="business-tagline">{{ t('settings.fields.tagline') }}</label><input id="business-tagline" v-model="identity.tagline" class="input" dir="auto"></div>

      <button class="muted text-xs underline" @click="more = !more">{{ more ? t('onboarding.lessFields') : t('onboarding.moreFields') }}</button>
      <div v-if="more" class="grid gap-4 sm:grid-cols-2">
        <div><label class="label" for="business-mission">{{ t('settings.fields.mission') }}</label><textarea id="business-mission" v-model="identity.mission" class="input" rows="2" dir="auto" /></div>
        <div><label class="label" for="business-vision">{{ t('settings.fields.vision') }}</label><textarea id="business-vision" v-model="identity.vision" class="input" rows="2" dir="auto" /></div>
        <div class="sm:col-span-2"><label class="label" for="business-values">{{ t('settings.fields.values') }}</label><input id="business-values" v-model="identity.values" class="input" dir="auto"></div>
        <div><label class="label" for="business-country">{{ t('settings.fields.country') }}</label><input id="business-country" v-model="identity.country" class="input"></div>
        <div>
          <label class="label" for="business-language">{{ t('settings.fields.language') }}</label>
          <select id="business-language" v-model="identity.language" class="input">
            <option v-for="code in BUSINESS_LANGUAGES" :key="code" :value="code">{{ languageLabel(code) }}</option>
          </select>
        </div>
      </div>

      <div>
        <p class="label">{{ t('onboarding.template') }}</p>
        <div class="grid gap-2 sm:grid-cols-3">
          <button v-for="template in templates" :key="template.id" type="button" class="rounded-lg border p-3 text-start transition" :class="identity.template === template.id ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500' : 'border-[var(--border)]'" @click="identity.template = template.id">
            <p class="text-sm font-semibold">{{ template.name }} <span v-if="template.id === suggested && suggested !== 'generic'" class="badge !bg-brand-500/15 !text-brand-600">{{ t('onboarding.suggested') }}</span></p>
            <p class="muted mt-0.5 line-clamp-2 text-xs">{{ template.description }}</p>
            <p class="muted mt-1 text-[11px]">{{ t('onboarding.templateStats', { agents: template.agents.length, kpis: template.kpis.length }) }}</p>
          </button>
        </div>
        <p class="muted mt-1 text-xs">{{ t('onboarding.templateHint') }}</p>
      </div>
      <div class="flex justify-end"><button class="btn btn-primary" :disabled="busy" @click="createBusiness">{{ t('actions.continue') }} <ArrowRight class="size-4 rtl:rotate-180" /></button></div>
    </section>

    <!-- 2 — Découverte -->
    <section v-else-if="step === 1" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">{{ t('onboarding.discovery.title') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('onboarding.discovery.hint') }}</p>
        <div class="mt-4 flex flex-wrap items-end gap-2">
          <div>
            <label class="label" for="source-type">{{ t('memory.sourceType') }}</label>
            <select id="source-type" v-model="newSource.type" class="input !w-44">
              <option v-for="type in SOURCE_TYPES" :key="type" :value="type">{{ t(`sourceTypes.${type}`) }}</option>
            </select>
          </div>
          <div class="min-w-64 flex-1">
            <label class="label" for="source-value">{{ t(`sourceFields.${newSource.type}`) }}</label>
            <textarea v-if="newSource.type === 'note'" id="source-value" v-model="newSource.content" class="input" rows="3" dir="auto" :placeholder="t('memory.notePlaceholder')" />
            <input v-else id="source-value" v-model="newSource.uri" class="input" dir="ltr" :placeholder="SOURCE_PLACEHOLDERS[newSource.type]" @keydown.enter="addSource">
          </div>
          <button class="btn" :disabled="busy || (newSource.type === 'note' ? !newSource.content.trim() : !newSource.uri.trim())" @click="addSource"><Plus class="size-4" /> {{ t('actions.add') }}</button>
        </div>

        <div class="mt-4 space-y-2">
          <div v-for="source in sources" :key="source.id" class="rounded-lg border p-3" style="border-color: var(--border)">
            <div class="flex items-start gap-3">
              <component :is="SOURCE_ICON[source.type]" class="muted mt-0.5 size-4 shrink-0" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ source.title || source.uri }}</p>
                <p class="muted truncate text-xs">{{ source.uri }} · {{ t('onboarding.discovery.read', { n: formatTokens(source.size) }) }}<template v-if="source.meta?.pages"> · {{ t('onboarding.discovery.pages', { n: source.meta.pages.length }) }}</template></p>
                <p v-if="source.error" class="text-xs text-red-500">{{ source.error }}</p>
              </div>
              <StatusBadge :status="source.status" />
              <button class="btn btn-ghost !p-1.5" :aria-label="t('actions.remove')" @click="removeSource(source.id)"><Trash2 class="size-4" /></button>
            </div>
            <div v-if="source.meta?.claude && (source.meta.claude.agents.length || source.meta.claude.skills.length || source.meta.claude.mcpServers.length)" class="mt-3 rounded-lg p-3 text-sm" style="background: var(--surface-2)">
              <p class="font-medium">{{ t('onboarding.discovery.claude') }}</p>
              <div v-if="source.meta.claude.skills.length" class="mt-2">
                <p class="label">{{ t('architecture.skills') }}</p>
                <label v-for="skill in source.meta.claude.skills" :key="skill.slug" class="flex items-start gap-2 py-0.5">
                  <input type="checkbox" class="mt-1" :checked="claudeSelection[source.id]?.skills.includes(skill.slug)" @change="toggleClaude(source.id, 'skills', skill.slug)">
                  <span>{{ skill.slug }} <span class="muted text-xs">— {{ skill.description.slice(0, 110) }}</span></span>
                </label>
              </div>
              <div v-if="source.meta.claude.agents.length" class="mt-2">
                <p class="label">{{ t('onboarding.discovery.claudeAgents') }}</p>
                <label v-for="agent in source.meta.claude.agents" :key="agent.slug" class="flex items-start gap-2 py-0.5">
                  <input type="checkbox" class="mt-1" :checked="claudeSelection[source.id]?.agents.includes(agent.slug)" @change="toggleClaude(source.id, 'agents', agent.slug)">
                  <span>{{ agent.slug }} <span class="muted text-xs">— {{ agent.description.slice(0, 110) }}</span></span>
                </label>
              </div>
              <p v-if="source.meta.claude.mcpServers.length" class="muted mt-2 text-xs">{{ t('onboarding.discovery.claudeMcp', { servers: source.meta.claude.mcpServers.map((s: any) => s.name).join(', ') }) }}</p>
            </div>
          </div>
        </div>
      </div>
      <div class="flex items-center justify-between">
        <p class="muted text-xs">{{ sources.length ? '' : t('onboarding.discovery.noSource') }}</p>
        <button class="btn btn-primary" :disabled="busy" @click="extract">{{ t('onboarding.discovery.extract') }} <ArrowRight class="size-4 rtl:rotate-180" /></button>
      </div>
    </section>

    <!-- 3 — Questions ciblées -->
    <section v-else-if="step === 2" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">{{ t('onboarding.questions.understood') }}</h2>
        <p class="mt-2 text-sm" dir="auto">{{ summary || t('onboarding.questions.noSummary') }}</p>
        <p class="muted mt-2 text-xs">{{ t('onboarding.questions.stats', { entities: memory?.entities.length ?? 0, score: memory?.completeness.score ?? 0 }) }}</p>
      </div>
      <div class="card p-6">
        <h2 class="text-base font-semibold">{{ openQuestions.length ? t('onboarding.questions.title', { n: openQuestions.length }) : t('onboarding.questions.none') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('onboarding.questions.hint') }}</p>
        <div v-for="question in openQuestions" :key="question.id" class="mt-4 rounded-lg border p-4" style="border-color: var(--border)">
          <p class="text-sm font-medium">{{ question.question }}</p>
          <p v-if="question.why" class="muted text-xs">{{ question.why }}</p>
          <AdviceCard :id="question.id" class="mt-3" subject="question" :initial="question.advice ?? null" @use="answers[question.id] = $event" />
          <label class="label mt-3" :for="`answer-${question.id}`">{{ t('memory.yourAnswer') }}</label>
          <textarea :id="`answer-${question.id}`" v-model="answers[question.id]" class="input" rows="2" dir="auto" />
          <div class="mt-2 flex gap-2">
            <button class="btn" :class="answers[question.id]?.trim() ? 'btn-primary' : ''" :disabled="busy || !answers[question.id]?.trim()" @click="answer(question)">{{ t('memory.answer') }}</button>
            <button class="btn btn-ghost" :disabled="busy" @click="answer(question, true)">{{ t('memory.skip') }}</button>
          </div>
        </div>
      </div>
      <div class="flex justify-between">
        <button class="btn" :disabled="busy" @click="goTo(1)"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('memory.tabs.sources') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="goTo(3)">{{ openQuestions.length ? t('onboarding.questions.skipAll') : t('actions.continue') }} <ArrowRight class="size-4 rtl:rotate-180" /></button>
      </div>
    </section>

    <!-- 4 — Validation -->
    <section v-else-if="step === 3" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">{{ t('onboarding.validation.title') }}</h2>
        <p class="mt-2 text-sm" dir="auto">{{ summary }}</p>
        <div v-for="[type, list] in entitiesByType" :key="type" class="mt-4">
          <p class="label">{{ entityTypeLabel(type, true) }}</p>
          <ul class="space-y-1 text-sm" dir="auto">
            <li v-for="entity in list" :key="entity.id"><strong>{{ entity.name }}</strong><span v-if="entity.summary" class="muted"> — {{ entity.summary }}</span></li>
          </ul>
        </div>
        <details v-for="doc in memory?.docs.filter((d: any) => d.content.trim())" :key="doc.id" class="mt-4">
          <summary class="cursor-pointer text-sm font-medium">{{ sectionTitle(doc.id) }}</summary>
          <div class="mt-2 rounded-lg p-4" style="background: var(--surface-2)"><Md :source="doc.content" dir="auto" /></div>
        </details>
        <p v-if="memory?.completeness.checks.some((c: any) => !c.ok)" class="mt-4 rounded-lg bg-amber-500/15 p-3 text-sm text-amber-800 dark:text-amber-200">
          {{ t('onboarding.validation.missing', { items: memory.completeness.checks.filter((c: any) => !c.ok).map((c: any) => c.label).join(' · ') }) }}
        </p>
        <p class="muted mt-3 text-xs">{{ t('onboarding.validation.editable') }}</p>
      </div>
      <div class="flex justify-between">
        <button class="btn" :disabled="busy" @click="goTo(2)"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('memory.tabs.questions') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="validate"><Check class="size-4" /> {{ t('onboarding.validation.confirm') }}</button>
      </div>
    </section>

    <!-- 5 — Agents -->
    <section v-else-if="step === 4 && config" class="space-y-4">
      <div class="card p-6">
        <h2 class="text-base font-semibold">{{ t('onboarding.team.title') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('onboarding.team.hint', { template: config.template?.name ?? '' }) }}</p>
        <div v-for="id in departmentIds" :key="id" class="mt-5">
          <div class="flex items-center justify-between">
            <p class="text-sm font-semibold">{{ departmentLabel(id) }} <span class="muted font-normal">· {{ t(`departments.${id}.focus`) }}</span></p>
            <button class="muted text-xs underline" @click="toggleDepartment(id)">{{ t('onboarding.team.toggleAll') }}</button>
          </div>
          <label v-for="agent in config.agents.filter((a: any) => a.department === id)" :key="agent.slug" class="mt-2 flex cursor-pointer items-start gap-3 rounded-lg border p-3" :class="enabled.includes(agent.slug) ? 'border-brand-500/60 bg-brand-500/5' : ''" style="border-color: var(--border)">
            <input type="checkbox" class="mt-1" :checked="enabled.includes(agent.slug)" @change="toggleAgent(agent.slug)">
            <span class="min-w-0">
              <span class="text-sm font-medium">{{ agent.name }}</span>
              <span v-if="agent.suggested" class="badge ms-2 !bg-brand-500/15 !text-brand-600 dark:!text-brand-300">{{ t('onboarding.team.suggested') }}</span>
              <span v-if="!state?.simulation" class="badge ms-2">{{ t('onboarding.team.model', { tier: tierLabel(agent.modelTier) }) }}</span>
              <span class="muted block text-xs">{{ agent.mission }}</span>
            </span>
          </label>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <button class="btn" :disabled="busy" @click="goTo(3)"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('onboarding.steps.validation') }}</button>
        <p class="muted ms-auto text-xs">{{ t('onboarding.team.count', { n: enabled.length }) }}</p>
        <button class="btn btn-primary" :disabled="busy" @click="configure">{{ t('actions.continue') }} <ArrowRight class="size-4 rtl:rotate-180" /></button>
      </div>
    </section>

    <!-- 6 — Activation -->
    <section v-else-if="step === 5" class="space-y-4">
      <div v-if="plan" class="card p-6">
        <h2 class="text-base font-semibold">{{ t('onboarding.activation.goals') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('onboarding.activation.goalsHint') }}</p>
        <div v-for="(goal, index) in plan.goals" :key="index" class="mt-3 rounded-lg border p-3" style="border-color: var(--border)">
          <div class="grid items-end gap-2 sm:grid-cols-12">
            <div class="sm:col-span-4"><label class="label" :for="`goal-name-${index}`">{{ t('onboarding.activation.goal') }}</label><input :id="`goal-name-${index}`" v-model="goal.name" class="input" dir="auto"></div>
            <div class="sm:col-span-3"><label class="label" :for="`goal-metric-${index}`">{{ t('onboarding.activation.metric') }}</label><input :id="`goal-metric-${index}`" v-model="goal.metric" class="input" dir="auto"></div>
            <div class="sm:col-span-2"><label class="label" :for="`goal-target-${index}`">{{ t('onboarding.activation.target') }}</label><input :id="`goal-target-${index}`" v-model="goal.target" class="input" dir="auto"></div>
            <div class="sm:col-span-2"><label class="label" :for="`goal-deadline-${index}`">{{ t('dashboard.plan.due') }}</label><input :id="`goal-deadline-${index}`" v-model="goal.deadline" class="input" dir="auto"></div>
            <button class="btn btn-ghost sm:col-span-1" :aria-label="t('onboarding.activation.removeGoal', { n: Number(index) + 1 })" @click="plan.goals.splice(index, 1)"><Trash2 class="size-4" /></button>
          </div>
        </div>
        <button class="btn mt-3" @click="plan.goals.push({ name: '', metric: '', target: '', deadline: '' })"><Plus class="size-4" /> {{ t('onboarding.activation.addGoal') }}</button>

        <h2 class="mt-8 text-base font-semibold">{{ t('onboarding.activation.roadmap') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('onboarding.activation.roadmapHint') }}</p>
        <div v-for="(item, index) in plan.roadmap" :key="index" class="mt-3 rounded-lg border p-3" style="border-color: var(--border)">
          <div class="grid items-end gap-2 sm:grid-cols-12">
            <div class="sm:col-span-4"><label class="label" :for="`item-title-${index}`">{{ t('onboarding.activation.item') }}</label><input :id="`item-title-${index}`" v-model="item.title" class="input" dir="auto"></div>
            <div class="sm:col-span-2">
              <label class="label" :for="`item-horizon-${index}`">{{ t('tasks.fields.horizon') }}</label>
              <select :id="`item-horizon-${index}`" v-model="item.horizon" class="input" @change="item.dueDate = defaultDue(item.horizon)"><option v-for="id in HORIZONS" :key="id" :value="id">{{ t(`horizons.${id}.label`) }}</option></select>
            </div>
            <div class="sm:col-span-3">
              <label class="label" :for="`item-agent-${index}`">{{ t('dashboard.plan.owner') }}</label>
              <select :id="`item-agent-${index}`" v-model="item.agent" class="input"><option value="">{{ t('app.you') }}</option><option v-for="agent in agents" :key="agent.slug" :value="agent.slug">{{ agent.name }}</option></select>
            </div>
            <div class="sm:col-span-2"><label class="label" :for="`item-due-${index}`">{{ t('dashboard.plan.due') }}</label><input :id="`item-due-${index}`" v-model="item.dueDate" type="date" class="input"></div>
            <button class="btn btn-ghost sm:col-span-1" :aria-label="t('onboarding.activation.removeItem', { n: Number(index) + 1 })" @click="plan.roadmap.splice(index, 1)"><Trash2 class="size-4" /></button>
          </div>
          <div class="mt-2"><label class="label" :for="`item-description-${index}`">{{ t('tasks.fields.description') }}</label><input :id="`item-description-${index}`" v-model="item.description" class="input" dir="auto"></div>
        </div>
        <button class="btn mt-3" @click="plan.roadmap.push({ title: '', description: '', horizon: 'next', agent: '', priority: 2, dueDate: defaultDue('next') })"><Plus class="size-4" /> {{ t('onboarding.activation.addItem') }}</button>
      </div>
      <EmptyState v-else-if="!busy" :title="t('onboarding.activation.failed')" :text="t('onboarding.activation.failedText')">
        <button class="btn btn-primary" @click="propose">{{ t('actions.retry') }}</button>
      </EmptyState>
      <div v-if="plan" class="flex flex-wrap justify-between gap-2">
        <button class="btn" :disabled="busy" @click="goTo(4)"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('onboarding.steps.agents') }}</button>
        <button class="btn btn-ghost ms-auto" :disabled="busy" @click="plan = null; propose()">{{ t('onboarding.activation.regenerate') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="activate"><Check class="size-4" /> {{ t('onboarding.activation.activate') }}</button>
      </div>
    </section>

    <p v-if="state?.simulation" class="muted mt-6 text-center text-xs">
      {{ t('onboarding.simulation') }} <NuxtLink to="/settings?tab=models" class="underline">{{ t('onboarding.addKey') }}</NuxtLink>
    </p>
  </div>
</template>
