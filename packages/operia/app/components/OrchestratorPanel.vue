<script setup lang="ts">
import { ArrowRight, BarChart3, BookOpen, CheckCheck, HelpCircle, Inbox, Lightbulb, ListChecks, Maximize2, MessageSquarePlus, Send, ShieldCheck, Sparkles, X } from 'lucide-vue-next'
import type { InboxItem } from '~/composables/useAssist'

// Panneau de l'orchestrateur, accessible depuis toutes les pages :
//  - « À faire » : ce qui attend l'utilisateur, avec l'avis préparé pour chaque élément ;
//  - « Guide » : ce que permet la page courante, questions à lui poser, conseils du moment ;
//  - « Discuter » : une conversation rapide, sans quitter la page.
const { api, currentId, toast } = useApp()
const { t, te, tm } = useI18n()
const route = useRoute()
const { panel, closePanel } = useOrchestratorPanel()
const { inbox, reload: reloadInbox } = useInbox()
const { runs } = useActivity()

const working = computed(() => runs.value.filter(run => run.agent === 'orchestrator'))
const statusText = computed(() => {
  const run = working.value[0]
  if (!run) return t('assist.panel.ready')
  return run.purpose === 'orchestrator.advice' ? t('assist.panel.advising') : t('assist.panel.thinking')
})

// ───────────── À faire ─────────────

const ORDER: InboxItem['kind'][] = ['approval', 'mission', 'question', 'outcome', 'todo']
const ICONS = { approval: ShieldCheck, mission: ListChecks, question: HelpCircle, outcome: BarChart3, todo: CheckCheck }
const groups = computed(() => ORDER
  .map(kind => ({ kind, items: (inbox.value?.items ?? []).filter(item => item.kind === kind) }))
  .filter(group => group.items.length))
const asking = ref('')

function meta(item: InboxItem): string {
  const parts: string[] = []
  if (item.kind === 'approval' || item.kind === 'todo') parts.push(approvalTypeLabel(item.type ?? ''))
  if (item.kind === 'outcome') parts.push(approvalTypeLabel(item.type ?? ''))
  if (item.kind === 'question' && item.topic) parts.push(sectionTitle(item.topic))
  if (item.kind === 'mission' && item.steps) parts.push(t('assist.inbox.steps', { n: item.steps }, item.steps))
  if (item.agent) parts.push(item.agent)
  parts.push(timeAgo(item.at))
  return parts.join(' · ')
}

async function askAdvice(item: InboxItem) {
  asking.value = item.id
  try {
    await api('/advice', { method: 'POST', body: { subject: item.kind, id: item.id, force: item.advice?.status === 'failed' } })
    await reloadInbox()
  }
  finally {
    asking.value = ''
  }
}

async function setAuto(value: boolean) {
  await api('/advice/auto', { method: 'PUT', body: { auto: value } })
  if (inbox.value) inbox.value.auto = value
  toast(value ? t('assist.inbox.autoOn') : t('assist.inbox.autoOff'), 'success')
}

function go(to: string) {
  closePanel()
  navigateTo(to)
}

// ───────────── Guide ─────────────

const guideKey = computed(() => {
  if (route.path.startsWith('/workflows')) return 'workflows'
  if (route.path.startsWith('/architecture')) return 'architecture'
  return ALL_NAV.find(item => isInSection(item, route.path))?.id ?? 'dashboard'
})
// Même nom que dans le menu ; seules les pages sans entrée de menu ont leur propre titre.
const guideTitle = computed(() => (te(`nav.${guideKey.value}`) ? t(`nav.${guideKey.value}`) : t(`assist.guide.titles.${guideKey.value}`)))
const prompts = computed(() => {
  const key = `assist.guide.pages.${guideKey.value}.prompts`
  return (tm(key) as unknown[]).map((_, index) => t(`${key}[${index}]`))
})
const insights = ref<any[]>([])

async function loadInsights() {
  if (!currentId.value) return
  try {
    insights.value = (await api<any[]>('/insights', { query: { status: 'new' }, silent: true })).slice(0, 3)
  }
  catch { /* facultatif */ }
}

// ───────────── Discuter ─────────────

const conversation = ref<any>(null)
const text = ref('')
const sending = ref(false)
const typing = ref(false)
const thread = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLTextAreaElement | null>(null)
const recent = computed(() => (conversation.value?.messages ?? []).slice(-12))

async function openConversation(id: string | null) {
  conversation.value = id ? await api(`/conversations/${id}`, { silent: true }) : null
  // La réponse est arrivée : plus rien n'est attendu.
  if (conversation.value?.messages?.at(-1)?.role !== 'user') typing.value = false
  await nextTick()
  thread.value?.scrollTo({ top: thread.value.scrollHeight })
}

async function loadChat() {
  if (!currentId.value) return
  const list = await api<any[]>('/conversations', { silent: true }).catch(() => [])
  await openConversation(conversation.value?.id ?? list[0]?.id ?? null)
}

async function send(value?: string) {
  const content = (value ?? text.value).trim()
  if (!content || sending.value) return
  sending.value = true
  // Affiché dès l'envoi : la réponse peut arriver avant celle de la requête.
  typing.value = true
  try {
    const result = await api('/chat', { method: 'POST', body: { conversationId: conversation.value?.id ?? null, text: content } })
    text.value = ''
    await openConversation(result.conversationId)
  }
  catch {
    typing.value = false
  }
  finally {
    sending.value = false
  }
}

function newConversation() {
  conversation.value = null
  typing.value = false
  text.value = ''
  nextTick(() => inputEl.value?.focus())
}

function ask(prompt: string) {
  panel.value.tab = 'chat'
  send(prompt)
}

// ───────────── Ouverture, onglets, événements ─────────────

watch(() => [panel.value.open, panel.value.tab] as const, async ([open, tab]) => {
  if (!open) return
  if (tab === 'inbox') reloadInbox()
  if (tab === 'guide') loadInsights()
  if (tab === 'chat') {
    await loadChat()
    const prepared = panel.value.ask
    if (prepared) {
      panel.value.ask = ''
      await send(prepared)
    }
    nextTick(() => inputEl.value?.focus())
  }
}, { immediate: true })

watch(currentId, () => {
  conversation.value = null
  typing.value = false
  insights.value = []
})

useLive(['chat.message', 'mission.'], () => {
  if (panel.value.open && panel.value.tab === 'chat' && conversation.value) openConversation(conversation.value.id)
}, 300)
useLiveRaw((event) => {
  if (event.businessId !== currentId.value) return
  // Pendant l'envoi d'un premier message, la conversation n'est pas encore connue.
  if (event.type === 'chat.typing' && (event.payload.conversationId === conversation.value?.id || sending.value)) typing.value = event.payload.active
})

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && panel.value.open) closePanel()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const tabs = computed(() => [
  { id: 'inbox' as const, label: t('assist.panel.tabs.inbox'), count: inbox.value?.total ?? 0 },
  { id: 'guide' as const, label: t('assist.panel.tabs.guide') },
  { id: 'chat' as const, label: t('assist.panel.tabs.chat') },
])
const VERDICT_TONES: Record<string, Tone> = { approve: 'green', edit: 'amber', reject: 'red', answer: 'green', unknown: 'gray' }
</script>

<template>
  <Teleport to="body">
    <div v-if="panel.open" class="lm-fade fixed inset-0 z-[55] bg-black/30 lg:bg-black/10" @mousedown.self="closePanel" />
    <aside
      v-if="panel.open"
      class="lm-slide fixed inset-y-0 end-0 z-[56] flex w-full max-w-[26rem] flex-col border-s shadow-2xl"
      style="background: var(--surface); border-color: var(--border)"
      role="dialog"
      aria-modal="true"
      :aria-label="t('assist.panel.title')"
    >
      <!-- En-tête -->
      <header class="lm-glow-top border-b px-4 pt-4" style="border-color: var(--border)">
        <div class="flex items-center gap-3">
          <span class="lm-orb size-10" :class="working.length ? 'is-busy' : ''"><Sparkles class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <p class="text-base font-semibold">{{ t('assist.panel.title') }}</p>
            <p class="muted flex items-center gap-1.5 truncate text-xs" role="status">
              <span class="lm-pulse is-sm" :class="working.length ? '' : 'is-idle'" /> {{ statusText }}
            </p>
          </div>
          <button class="btn btn-ghost !p-1.5" :aria-label="t('actions.close')" @click="closePanel"><X class="size-4" /></button>
        </div>
        <nav class="mt-3 flex gap-1" role="tablist">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            role="tab"
            :aria-selected="panel.tab === tab.id"
            class="-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition"
            :class="panel.tab === tab.id ? 'border-brand-500 text-brand-600 dark:text-brand-300' : 'muted border-transparent hover:text-[var(--text)]'"
            @click="panel.tab = tab.id"
          >
            {{ tab.label }}
            <span v-if="tab.count" class="rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white">{{ tab.count }}</span>
          </button>
        </nav>
      </header>

      <!-- À faire -->
      <div v-if="panel.tab === 'inbox'" class="flex-1 overflow-y-auto p-3">
        <div v-if="!inbox" class="space-y-3 p-1">
          <div v-for="n in 3" :key="n" class="lm-skeleton h-16" />
        </div>
        <div v-else-if="!inbox.items.length" class="px-4 py-12 text-center">
          <span class="lm-orb mx-auto size-12"><CheckCheck class="size-6" /></span>
          <p class="mt-4 text-sm font-medium">{{ t('assist.inbox.emptyTitle') }}</p>
          <p class="muted mx-auto mt-1 max-w-xs text-sm">{{ t('assist.inbox.emptyText') }}</p>
          <button class="btn mt-4" @click="panel.tab = 'guide'"><Lightbulb class="size-4" /> {{ t('assist.inbox.whatNext') }}</button>
        </div>

        <section v-for="group in groups" :key="group.kind" class="mb-4">
          <p class="eyebrow mb-1.5 flex items-center gap-1.5 px-1">
            <component :is="ICONS[group.kind]" class="size-3.5" /> {{ t(`assist.inbox.groups.${group.kind}`) }}
            <span class="font-mono">· {{ inbox?.counts[group.kind] ?? group.items.length }}</span>
          </p>
          <div class="space-y-2">
            <article v-for="item in group.items" :key="item.id" class="card lm-lift p-3">
              <p class="line-clamp-2 text-sm font-medium" dir="auto">{{ item.title }}</p>
              <p class="muted mt-0.5 truncate text-xs">{{ meta(item) }}</p>
              <p v-if="item.reviews?.length" class="mt-1 flex flex-wrap gap-1"><ReviewBadges :reviews="item.reviews" pending /></p>
              <p v-if="item.kind === 'todo' && item.failed" class="mt-1 line-clamp-2 text-xs text-red-600 dark:text-red-400" dir="auto">{{ item.detail }}</p>

              <!-- Avis de l'orchestrateur (validations et questions) -->
              <div v-if="(item.kind === 'approval' && item.type !== 'checkpoint') || item.kind === 'question'" class="mt-2 rounded-lg px-2.5 py-2" style="background: var(--surface-2)">
                <template v-if="item.advice?.status === 'ready'">
                  <div class="flex items-center gap-1.5">
                    <Sparkles class="size-3.5 text-brand-500" />
                    <StatusBadge v-if="item.advice.verdict" :label="t(`assist.advice.verdicts.${item.advice.verdict}`)" :tone="VERDICT_TONES[item.advice.verdict] ?? 'gray'" />
                  </div>
                  <p class="mt-1 line-clamp-3 text-xs leading-relaxed" dir="auto">{{ item.advice.summary }}</p>
                </template>
                <div v-else-if="item.advice?.status === 'pending'" class="space-y-1.5" aria-busy="true">
                  <p class="muted flex items-center gap-1.5 text-xs"><span class="lm-pulse is-sm" /> {{ t('assist.advice.pendingShort') }}</p>
                  <div class="lm-skeleton h-2.5 w-10/12" />
                </div>
                <button v-else v-show="can('contributor')" class="flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:underline disabled:opacity-50 dark:text-brand-300" :disabled="asking === item.id" @click="askAdvice(item)">
                  <Sparkles class="size-3.5" /> {{ item.advice?.status === 'failed' ? t('assist.advice.retry') : t('assist.advice.ask') }}
                </button>
              </div>

              <button class="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300" @click="go(inboxLink(item))">
                {{ t(`assist.inbox.actions.${item.kind}`) }} <ArrowRight class="size-3.5 rtl:rotate-180" />
              </button>
            </article>
          </div>
        </section>
      </div>

      <!-- Guide -->
      <div v-else-if="panel.tab === 'guide'" class="flex-1 space-y-5 overflow-y-auto p-4">
        <section>
          <p class="eyebrow mb-1.5">{{ t('assist.guide.onThisPage') }}</p>
          <h3 class="text-sm font-semibold">{{ guideTitle }}</h3>
          <p class="muted mt-1 text-sm leading-relaxed">{{ t(`assist.guide.pages.${guideKey}.text`) }}</p>
          <button v-if="guideKey !== 'docs'" class="btn mt-3" @click="go('/docs')"><BookOpen class="size-4" /> {{ t('assist.guide.openDocs') }}</button>
        </section>
        <section>
          <p class="eyebrow mb-1.5">{{ t('assist.guide.askMe') }}</p>
          <div class="space-y-1.5">
            <button v-for="prompt in prompts" :key="prompt" class="btn h-auto w-full justify-start py-2 text-start font-normal" @click="ask(prompt)">
              <Sparkles class="size-3.5 shrink-0 text-brand-500" /> <span dir="auto">{{ prompt }}</span>
            </button>
          </div>
        </section>
        <section v-if="insights.length">
          <p class="eyebrow mb-1.5">{{ t('assist.guide.advice') }}</p>
          <div class="space-y-2">
            <button v-for="insight in insights" :key="insight.id" class="card lm-lift block w-full p-3 text-start" @click="go('/advisor')">
              <p class="text-sm font-medium" dir="auto">{{ insight.title }}</p>
              <p class="muted mt-0.5 line-clamp-2 text-xs" dir="auto">{{ insight.detail }}</p>
            </button>
          </div>
        </section>
        <section class="muted space-y-1.5 text-xs">
          <p class="eyebrow">{{ t('assist.guide.shortcuts') }}</p>
          <p class="flex items-center gap-2"><span class="kbd">Ctrl</span><span class="kbd">K</span> {{ t('assist.guide.shortcutPalette') }}</p>
          <p class="flex items-center gap-2"><span class="kbd">Ctrl</span><span class="kbd">J</span> {{ t('assist.guide.shortcutPanel') }}</p>
        </section>
      </div>

      <!-- Discuter -->
      <template v-else>
        <div class="flex items-center justify-between gap-2 border-b px-3 py-2" style="border-color: var(--border)">
          <p class="muted min-w-0 truncate text-xs" dir="auto">{{ conversation?.title ?? t('assist.chat.new') }}</p>
          <div class="flex shrink-0 gap-1">
            <button v-if="can('contributor')" class="btn btn-ghost !p-1.5" :title="t('assist.chat.newTitle')" :aria-label="t('assist.chat.newTitle')" @click="newConversation"><MessageSquarePlus class="size-4" /></button>
            <button class="btn btn-ghost !p-1.5" :title="t('assist.chat.expand')" :aria-label="t('assist.chat.expand')" @click="go(conversation ? `/chat?c=${conversation.id}` : '/chat')"><Maximize2 class="size-4" /></button>
          </div>
        </div>
        <div ref="thread" class="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
          <div v-if="!recent.length" class="px-2 py-8 text-center">
            <span class="lm-orb mx-auto size-11"><Sparkles class="size-5" /></span>
            <p class="mt-3 text-sm font-medium">{{ t('assist.chat.emptyTitle') }}</p>
            <p class="muted mt-1 text-xs">{{ t('assist.chat.emptyText') }}</p>
            <div class="mt-4 space-y-1.5">
              <button v-if="can('contributor')" v-for="prompt in prompts.slice(0, 3)" :key="prompt" class="btn h-auto w-full justify-start py-2 text-start text-xs font-normal" @click="send(prompt)">
                <span dir="auto">{{ prompt }}</span>
              </button>
            </div>
          </div>
          <template v-for="message in recent" :key="message.id">
            <div v-if="message.role === 'user'" class="flex justify-end">
              <div class="max-w-[85%] rounded-2xl rounded-ee-sm bg-brand-600 px-3 py-2 text-sm whitespace-pre-wrap text-white" dir="auto"><span v-if="message.meta?.by && authorName(message.meta.by)" class="block text-[11px] font-semibold text-white/80"><bdi>{{ authorName(message.meta.by) }}</bdi></span>{{ message.content }}</div>
            </div>
            <div v-else class="flex gap-2">
              <span class="lm-orb mt-0.5 size-6"><Sparkles class="size-3" /></span>
              <div class="min-w-0 max-w-[88%] rounded-2xl rounded-ss-sm px-3 py-2" :class="message.kind === 'notice' ? 'bg-amber-500/15' : ''" :style="message.kind === 'notice' ? '' : 'background: var(--surface-2)'">
                <template v-if="message.kind === 'plan'">
                  <p class="text-sm" dir="auto">{{ message.content }}</p>
                  <button class="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300" @click="go(`/chat?c=${conversation.id}`)">
                    {{ t('assist.chat.reviewPlan') }} <ArrowRight class="size-3.5 rtl:rotate-180" />
                  </button>
                </template>
                <template v-else>
                  <p v-if="message.kind === 'result'" class="mb-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{{ t('chat.missionSummary') }}</p>
                  <Md :source="message.content" />
                </template>
              </div>
            </div>
          </template>
          <div v-if="typing" class="muted flex items-center gap-2 text-xs" role="status">
            <span class="lm-pulse is-sm" /> {{ working[0]?.tool || t('chat.thinking') }}
          </div>
        </div>
        <ReadOnlyNotice role="contributor" class="m-3" />
        <form v-if="can('contributor')" class="flex items-end gap-2 border-t p-3" style="border-color: var(--border)" @submit.prevent="send()">
          <textarea
            ref="inputEl"
            v-model="text"
            class="input max-h-32 min-h-[40px] flex-1 resize-none"
            rows="1"
            :placeholder="t('assist.chat.placeholder')"
            :aria-label="t('chat.inputLabel')"
            dir="auto"
            @keydown.enter.exact.prevent="send()"
          />
          <button class="btn btn-primary h-10" :disabled="sending || !text.trim()" :aria-label="t('chat.send')"><Send class="size-4 rtl:-scale-x-100" /></button>
        </form>
      </template>

      <!-- Pied : préparation automatique des avis -->
      <footer v-if="panel.tab === 'inbox' && inbox" class="flex items-start gap-3 border-t px-4 py-3" style="border-color: var(--border)">
        <Inbox class="muted mt-0.5 size-4 shrink-0" />
        <label class="flex flex-1 cursor-pointer items-start justify-between gap-3 text-xs">
          <span>
            <span class="block font-medium">{{ t('assist.inbox.auto') }}</span>
            <span class="muted block">{{ t('assist.inbox.autoHint') }}</span>
          </span>
          <input :disabled="!can('admin')" type="checkbox" class="mt-0.5 size-4 accent-[rgb(var(--accent-rgb))]" :checked="inbox.auto" @change="setAuto(($event.target as HTMLInputElement).checked)">
        </label>
      </footer>
    </aside>
  </Teleport>
</template>
