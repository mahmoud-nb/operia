<script setup lang="ts">
import { RefreshCw, Sparkles } from 'lucide-vue-next'

// Business Advisor : conseils pertinents, priorisés, explicables. Chaque conseil
// dit pourquoi il existe et propose une action.
const { api, currentId, toast } = useApp()
const { t, te } = useI18n()

const insights = ref<any[]>([])
const tab = ref('new')
const reviewing = ref(false)
const review = ref('')

const KIND_TONES: Record<string, Tone> = { gap: 'amber', opportunity: 'green', risk: 'red', improvement: 'violet', cost: 'blue', system: 'gray' }
const actionLabel = (type: string) => (te(`advisor.actions.${type}`) ? t(`advisor.actions.${type}`) : t('advisor.actions.apply'))

const list = computed(() => insights.value.filter(i => (tab.value === 'new' ? i.status === 'new' : i.status !== 'new')))
const tabs = computed(() => [
  { id: 'new', label: t('advisor.tabs.new'), count: insights.value.filter(i => i.status === 'new').length },
  { id: 'archive', label: t('advisor.tabs.archive') },
])

async function load() {
  if (!currentId.value) return
  insights.value = await api('/insights')
}

async function scan() {
  const result = await api('/advisor/scan', { method: 'POST' })
  toast(t('advisor.scanned', { created: result.created, resolved: result.resolved }), 'success')
  await load()
}

async function strategic() {
  reviewing.value = true
  review.value = ''
  try {
    const result = await api('/advisor/review', { method: 'POST' })
    review.value = result.summary
    toast(t('advisor.reviewed', { n: result.created }), 'success')
    await load()
  }
  finally {
    reviewing.value = false
  }
}

async function apply(insight: any) {
  const result = await api(`/insights/${insight.id}/apply`, { method: 'POST' })
  if (result.kind === 'mission') toast(t('chat.planProposed'), 'success')
  if (result.kind === 'approval') toast(t('advisor.revisionProposed'), 'success')
  if (result.kind === 'question') toast(t('advisor.questionAdded'), 'success')
  await load()
  if (result.to) navigateTo(result.to)
}

async function setStatus(insight: any, status: string) {
  await api(`/insights/${insight.id}`, { method: 'POST', body: { status } })
  await load()
}

onMounted(load)
watch(currentId, load)
useLive(['insights.', 'insight.'], load)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.advisor')" :subtitle="t('advisor.subtitle')">
      <button v-if="can('contributor')" class="btn" @click="scan"><RefreshCw class="size-4" /> {{ t('advisor.rescan') }}</button>
      <button v-if="can('contributor')" class="btn" :disabled="reviewing" @click="strategic"><Sparkles class="size-4" /> {{ reviewing ? t('advisor.reviewing') : t('advisor.review') }}</button>
    </PageHeader>

    <div v-if="review" class="card mb-5 p-4">
      <p class="label">{{ t('advisor.lastReview') }}</p>
      <Md :source="review" />
    </div>

    <Tabs v-model="tab" :tabs="tabs" />
    <EmptyState v-if="!list.length" :title="tab === 'new' ? t('advisor.emptyNew') : t('advisor.emptyArchive')" :text="t('advisor.emptyText')" />

    <div class="space-y-3">
      <article v-for="(insight, index) in list" :key="insight.id" class="card p-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="size-2 rounded-full" :class="insight.priority === 1 ? 'bg-red-500' : insight.priority === 2 ? 'bg-amber-500' : 'bg-slate-400'" :title="t('advisor.priority', { n: insight.priority })" />
          <StatusBadge :label="t(`insightKinds.${insight.kind}`)" :tone="KIND_TONES[insight.kind]" />
          <StatusBadge v-if="insight.status !== 'new'" :status="insight.status" />
          <span class="muted ms-auto text-xs">{{ originLabel(insight.origin) }} · {{ timeAgo(insight.createdAt) }}</span>
        </div>
        <h3 class="mt-2 text-sm font-semibold">{{ insight.title }}</h3>
        <p class="mt-1 text-sm">{{ insight.detail }}</p>
        <p v-if="insight.why" class="muted mt-2 text-xs"><strong>{{ t('advisor.why') }}</strong> {{ insight.why }}</p>
        <div v-if="insight.status === 'new'" class="mt-3 flex flex-wrap gap-2">
          <button v-if="insight.action?.type" v-show="can('contributor')" class="btn" :class="index === 0 ? 'btn-primary' : ''" @click="apply(insight)">{{ actionLabel(insight.action.type) }}</button>
          <button v-if="can('contributor')" class="btn" @click="setStatus(insight, 'done')">{{ t('advisor.markDone') }}</button>
          <button v-if="can('contributor')" class="btn btn-ghost" @click="setStatus(insight, 'dismissed')">{{ t('advisor.dismiss') }}</button>
        </div>
        <button v-else v-show="can('contributor')" class="btn btn-ghost mt-2 !px-0 text-xs" @click="setStatus(insight, 'new')">{{ t('advisor.reopen') }}</button>
      </article>
    </div>
  </div>
</template>
