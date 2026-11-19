<script setup lang="ts">
import { Check, CheckCheck, Copy, Play, X } from 'lucide-vue-next'

// Validation humaine : rien ne sort du système sans passer par ici.
const { api, currentId, toast } = useApp()
const { t } = useI18n()

const tab = ref('pending')
const data = ref<any>({ items: [], counts: {}, agents: [] })
const selected = ref<any>(null)
const draft = ref('')
const note = ref('')
const busy = ref(false)

const tabs = computed(() => [
  { id: 'pending', label: t('approvals.tabs.pending'), count: data.value.counts.pending ?? 0 },
  { id: 'todo', label: t('approvals.tabs.todo'), count: (data.value.counts.approved ?? 0) + (data.value.counts.failed ?? 0) },
  { id: 'history', label: t('approvals.tabs.history') },
])
const agentName = (slug: string) => data.value.agents.find((a: any) => a.slug === slug)?.name ?? slug

async function load() {
  if (!currentId.value) return
  data.value = await api('/approvals', { query: { status: tab.value } })
  if (selected.value) selected.value = data.value.items.find((i: any) => i.id === selected.value.id) ?? null
}

function open(item: any) {
  selected.value = item
  draft.value = item.payload?.content ?? ''
  note.value = ''
}

async function decide(action: 'approve' | 'reject' | 'manual_done') {
  if (action === 'reject' && !note.value.trim()) return toast(t('approvals.reasonRequired'), 'error')
  busy.value = true
  try {
    const edited = action === 'approve' && draft.value !== (selected.value.payload?.content ?? '')
    await api(`/approvals/${selected.value.id}/decide`, {
      method: 'POST',
      body: { action, note: note.value, ...(edited ? { payload: { content: draft.value, editedByUser: true } } : {}) },
    })
    toast(t(`approvals.toast.${action}`), 'success')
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
useLive(['approval.'], load)
</script>

<template>
  <div>
    <PageHeader :title="t('approvals.title')" :subtitle="t('approvals.subtitle')" />
    <Tabs v-model="tab" :tabs="tabs" />

    <EmptyState v-if="!data.items.length" :title="tab === 'pending' ? t('approvals.emptyPending') : t('approvals.empty')" :text="t('approvals.emptyText')" />

    <div class="space-y-3">
      <button v-for="item in data.items" :key="item.id" class="card block w-full px-4 py-3 text-start transition hover:border-brand-400" @click="open(item)">
        <div class="flex flex-wrap items-center gap-2">
          <span class="badge">{{ approvalTypeLabel(item.type) }}</span>
          <span v-if="item.payload?.channel" class="badge">{{ item.payload.channel }}</span>
          <StatusBadge :status="item.status" :label="item.status === 'approved' ? t('approvals.toDoManually') : undefined" />
          <span class="muted ms-auto text-xs">{{ agentName(item.agentSlug) }} · {{ timeAgo(item.createdAt) }}</span>
        </div>
        <p class="mt-1.5 text-sm font-medium">{{ item.title }}</p>
        <p class="muted line-clamp-2 text-sm">{{ item.summary }}</p>
      </button>
    </div>

    <Modal :open="Boolean(selected)" size="xl" :title="selected?.title" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <div class="flex flex-wrap gap-2">
          <span class="badge">{{ approvalTypeLabel(selected.type) }}</span>
          <span v-if="selected.payload?.channel" class="badge">{{ t('approvals.channel', { channel: selected.payload.channel }) }}</span>
          <span v-if="selected.payload?.target" class="badge">{{ t('approvals.target', { target: selected.payload.target }) }}</span>
          <span class="badge">{{ t('approvals.preparedBy', { agent: agentName(selected.agentSlug) }) }}</span>
          <StatusBadge :status="selected.status" />
        </div>
        <p class="text-sm">{{ selected.summary }}</p>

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

        <div>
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
          <label class="label" for="approval-note">{{ selected.status === 'pending' ? t('approvals.commentLabel') : t('approvals.linkLabel') }}</label>
          <input id="approval-note" v-model="note" class="input" :placeholder="selected.status === 'pending' ? t('approvals.commentPlaceholder') : t('approvals.linkPlaceholder')">
        </div>
      </div>
      <template #footer>
        <template v-if="selected?.status === 'pending'">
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
  </div>
</template>
