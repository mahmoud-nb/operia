<script setup lang="ts">
import { Plus, Send, Sparkles, Trash2, Workflow } from 'lucide-vue-next'

// L'orchestrateur est le seul interlocuteur : on lui parle ici, il propose des plans
// que l'on valide dans le fil de la conversation.
const { api, currentId, toast } = useApp()
const { t, tm } = useI18n()
const route = useRoute()
const router = useRouter()

const conversations = ref<any[]>([])
const active = ref<any>(null)
const agents = ref<any[]>([])
const workflows = ref<any[]>([])
const text = ref('')
const typing = ref(false)
const activity = ref('')
const sending = ref(false)
const thread = ref<HTMLElement | null>(null)
const workflowModal = ref<any>(null)
const workflowParams = ref<Record<string, string>>({})

const SUGGESTIONS = computed(() => (tm('chat.suggestions') as unknown[]).map((_, index) => t(`chat.suggestions[${index}]`)))

async function loadList() {
  if (!currentId.value) return
  conversations.value = await api('/conversations')
}

async function open(id: string | null) {
  active.value = id ? await api(`/conversations/${id}`) : null
  // La réponse est arrivée : plus rien n'est attendu.
  if (active.value?.messages?.at(-1)?.role !== 'user') typing.value = false
  await nextTick()
  thread.value?.scrollTo({ top: thread.value.scrollHeight })
}

async function init() {
  await loadList()
  const [agentData, workflowData] = await Promise.all([api('/agents'), api('/workflows')])
  agents.value = agentData.agents
  workflows.value = workflowData.filter((w: any) => w.available)
  // Demande préparée par une autre page (pipeline) : nouvelle conversation, texte à relire avant l'envoi.
  const prepared = String(route.query.ask ?? '').trim()
  if (prepared) {
    await open(null)
    text.value = prepared
    router.replace({ query: {} })
  }
  else if (route.query.new) {
    await open(null)
    router.replace({ query: {} })
  }
  else {
    // Conversation demandée (?c=…), sinon la plus récente.
    const requested = String(route.query.c ?? '')
    await open(conversations.value.some(c => c.id === requested) ? requested : conversations.value[0]?.id ?? null)
  }
}

watch(() => [route.query.c, route.query.new], ([c, fresh]) => {
  if (fresh) {
    open(null)
    router.replace({ query: {} })
  }
  else if (c && c !== active.value?.id) open(String(c))
})

async function send(value?: string) {
  const content = (value ?? text.value).trim()
  if (!content || sending.value) return
  sending.value = true
  // Affiché dès l'envoi : la réponse peut arriver avant celle de la requête.
  typing.value = true
  try {
    const result = await api('/chat', { method: 'POST', body: { conversationId: active.value?.id ?? null, text: content } })
    text.value = ''
    await loadList()
    await open(result.conversationId)
  }
  catch {
    typing.value = false
  }
  finally {
    sending.value = false
  }
}

async function remove(id: string) {
  await api(`/conversations/${id}`, { method: 'DELETE' })
  await loadList()
  await open(conversations.value[0]?.id ?? null)
}

function startWorkflow(workflow: any) {
  workflowParams.value = Object.fromEntries(workflow.params.map((p: any) => [p.key, '']))
  workflowModal.value = workflow
}

async function launchWorkflow() {
  const workflow = workflowModal.value
  await api(`/workflows/${workflow.id}/start`, { method: 'POST', body: { params: workflowParams.value } })
  workflowModal.value = null
  toast(t('chat.planProposed'), 'success')
  await loadList()
  await open(conversations.value[0]?.id ?? null)
}

const missionOf = (message: any) => active.value?.missions.find((m: any) => m.id === message.meta?.missionId)

onMounted(init)
watch(currentId, init)
useLive(['chat.message', 'mission.', 'task.'], async (event) => {
  if (event.type === 'chat.message' && event.payload.conversationId !== active.value?.id) return loadList()
  if (active.value) await open(active.value.id)
}, 300)
useLiveRaw((event) => {
  if (event.businessId !== currentId.value) return
  if (event.type === 'chat.typing' && (event.payload.conversationId === active.value?.id || sending.value)) typing.value = event.payload.active
  if (event.type === 'run.tool') activity.value = toolLabel(event.payload.tool, event.payload.label)
  if (event.type === 'run.started') activity.value = `${event.payload.agentName} — ${event.payload.title || t('chat.working')}`
  if (event.type === 'run.finished') activity.value = ''
})
</script>

<template>
  <div class="flex h-[calc(100dvh-6.5rem)] gap-5">
    <div class="hidden w-56 shrink-0 flex-col md:flex">
      <button class="btn mb-3 w-full" @click="open(null)"><Plus class="size-4" /> {{ t('chat.new') }}</button>
      <div class="flex-1 space-y-1 overflow-y-auto">
        <div
          v-for="item in conversations"
          :key="item.id"
          class="group flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm"
          :class="item.id === active?.id ? 'bg-brand-500/10 font-medium' : 'hover:bg-[var(--surface-2)]'"
        >
          <button class="min-w-0 flex-1 truncate text-start" @click="open(item.id)">{{ item.title }}</button>
          <button class="hidden shrink-0 opacity-60 group-hover:block hover:opacity-100" :aria-label="t('actions.delete')" @click="remove(item.id)"><Trash2 class="size-3.5" /></button>
        </div>
      </div>
      <div class="mt-3 border-t pt-3" style="border-color: var(--border)">
        <p class="muted mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wide uppercase"><Workflow class="size-3.5" /> {{ t('chat.workflows') }}</p>
        <button v-for="workflow in workflows" :key="workflow.id" class="block w-full truncate rounded-lg px-2.5 py-1.5 text-start text-xs hover:bg-[var(--surface-2)]" :title="workflow.description" @click="startWorkflow(workflow)">
          {{ workflow.title.replace(/\s*:?\s*\{\{.*?\}\}/g, '') }}
        </button>
      </div>
    </div>

    <div class="card flex min-w-0 flex-1 flex-col">
      <div ref="thread" class="flex-1 space-y-4 overflow-y-auto p-5">
        <div v-if="!active?.messages.length" class="mx-auto mt-10 max-w-xl text-center">
          <span class="lm-orb mx-auto mb-4 size-12"><Sparkles class="size-6" /></span>
          <h2 class="text-lg font-semibold">{{ t('chat.emptyTitle') }}</h2>
          <p class="muted mt-1 text-sm">{{ t('chat.emptyText') }}</p>
          <div class="mt-5 grid gap-2 sm:grid-cols-2">
            <button v-for="suggestion in SUGGESTIONS" :key="suggestion" class="btn h-auto justify-start py-2.5 text-start" @click="send(suggestion)">{{ suggestion }}</button>
          </div>
        </div>

        <template v-for="message in active?.messages" :key="message.id">
          <div v-if="message.role === 'user'" class="flex justify-end">
            <div class="max-w-[80%] rounded-2xl rounded-ee-sm bg-brand-600 px-4 py-2.5 text-sm whitespace-pre-wrap text-white">{{ message.content }}</div>
          </div>
          <div v-else-if="message.kind === 'plan' && missionOf(message)" class="max-w-full">
            <p class="muted mb-1.5 text-xs">{{ t('chat.planBy') }}</p>
            <MissionPlan :mission="missionOf(message)" :agents="agents" @changed="open(active.id)" />
          </div>
          <div v-else class="flex gap-3">
            <span class="lm-orb mt-0.5 size-7"><Sparkles class="size-3.5" /></span>
            <div class="min-w-0 max-w-[85%]">
              <div class="rounded-2xl rounded-ss-sm px-4 py-2.5" :class="message.kind === 'notice' ? 'bg-amber-500/15' : ''" :style="message.kind === 'notice' ? '' : 'background: var(--surface-2)'">
                <p v-if="message.kind === 'result'" class="mb-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{{ t('chat.missionSummary') }}</p>
                <Md :source="message.content" />
              </div>
              <div v-if="message.meta?.effects?.length" class="mt-1.5 flex flex-wrap gap-1.5">
                <span v-for="effect in message.meta.effects" :key="effect.id" class="badge">{{ effect.label }}</span>
              </div>
              <p class="muted mt-1 text-[11px]">{{ formatDate(message.createdAt) }}</p>
            </div>
          </div>
        </template>

        <div v-if="typing || activity" class="muted flex items-center gap-2 text-xs" role="status">
          <span class="lm-pulse is-sm" />
          {{ activity || t('chat.thinking') }}
        </div>
      </div>

      <form class="flex items-end gap-2 border-t p-3" style="border-color: var(--border)" @submit.prevent="send()">
        <textarea
          v-model="text"
          class="input max-h-40 min-h-[42px] flex-1 resize-y"
          rows="1"
          :placeholder="t('chat.placeholder')"
          :aria-label="t('chat.inputLabel')"
          @keydown.enter.exact.prevent="send()"
        />
        <button class="btn btn-primary h-[42px]" :disabled="sending || !text.trim()" :aria-label="t('chat.send')"><Send class="size-4 rtl:-scale-x-100" /></button>
      </form>
    </div>

    <Modal :open="Boolean(workflowModal)" size="md" :title="workflowModal?.title.replace(/\s*:?\s*\{\{.*?\}\}/g, '')" @close="workflowModal = null">
      <p class="muted mb-4 text-sm">{{ workflowModal?.description }}</p>
      <div v-for="param in workflowModal?.params" :key="param.key" class="mb-3">
        <label class="label">{{ param.label }}<span v-if="param.required"> *</span></label>
        <input v-model="workflowParams[param.key]" class="input">
      </div>
      <p class="label mt-4">{{ t('chat.steps') }}</p>
      <ol class="list-decimal space-y-1 ps-5 text-sm">
        <li v-for="step in workflowModal?.steps" :key="step.title">{{ step.title.replace(/\{\{.*?\}\}/g, '…') }} <span class="muted">— {{ step.agent }}</span></li>
      </ol>
      <template #footer>
        <button class="btn" @click="workflowModal = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" @click="launchWorkflow">{{ t('chat.preparePlan') }}</button>
      </template>
    </Modal>
  </div>
</template>
