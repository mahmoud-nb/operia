<script setup lang="ts">
import { Ban, Check, ChevronDown, Circle, CirclePause, LoaderCircle, SkipForward, TriangleAlert } from 'lucide-vue-next'

// Passages d'une ou de plusieurs routines : où en est chaque étape, et où retrouver ce
// qu'elle a produit (mission, rapport, éléments à valider).
const props = defineProps<{ runs: any[], /** Affiche le nom du business (page d'une routine). */ byBusiness?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const { api, currentId, select } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()

const STATE_ICONS: Record<string, any> = { todo: Circle, running: LoaderCircle, waiting: CirclePause, done: Check, skipped: SkipForward, failed: TriangleAlert }
const STATE_TONES: Record<string, string> = { todo: 'muted', running: 'text-blue-600 dark:text-blue-400', waiting: 'text-amber-600 dark:text-amber-400', done: 'text-emerald-600 dark:text-emerald-400', skipped: 'muted', failed: 'text-red-600 dark:text-red-400' }
const ACTIVE = ['queued', 'running', 'waiting']
const opened = ref<string[]>([])
const isOpen = (run: any) => opened.value.includes(run.id) || ['running', 'waiting'].includes(run.status)
const toggle = (run: any) => { opened.value = opened.value.includes(run.id) ? opened.value.filter(id => id !== run.id) : [...opened.value, run.id] }

async function stop(run: any) {
  if (!(await confirm({ title: t('routines.stop.title'), text: t('routines.stop.text'), label: t('routines.stop.label'), danger: true }))) return
  await api(`/routine-runs/${run.id}/cancel`, { method: 'POST' })
  emit('changed')
}

/** Ce qu'une routine globale a produit se trouve dans le business concerné. */
function go(run: any, to: string) {
  if (run.businessId !== currentId.value) select(run.businessId)
  navigateTo(to)
}
void props
</script>

<template>
  <div class="card">
    <div v-for="run in runs" :key="run.id" class="not-first:row-sep">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
        <button class="flex min-w-0 flex-1 basis-52 items-center gap-2 text-start" :aria-expanded="isOpen(run)" @click="toggle(run)">
          <ChevronDown class="size-4 shrink-0 transition" :class="isOpen(run) ? '' : '-rotate-90 rtl:rotate-90'" />
          <span class="min-w-0">
            <span class="block truncate text-sm font-medium"><bdi>{{ byBusiness ? run.business : run.name }}</bdi></span>
            <span class="muted block text-xs">{{ formatDate(run.createdAt) }} · {{ t(`routines.trigger.${run.trigger}`) }}<template v-if="run.cost"> · {{ formatCost(run.cost) }}</template></span>
          </span>
        </button>
        <button v-if="run.pending" class="btn !py-1 text-xs" @click="go(run, '/approvals')">{{ t('routines.pending', { n: run.pending }, run.pending) }}</button>
        <StatusBadge :status="run.status" :label="run.status === 'queued' ? t('routines.queued') : undefined" />
        <button v-if="ACTIVE.includes(run.status)" v-show="can('contributor')" class="btn btn-ghost btn-icon" :aria-label="t('routines.stop.label')" :title="t('routines.stop.label')" @click="stop(run)"><Ban class="size-4" /></button>
      </div>
      <ol v-if="isOpen(run)" class="space-y-2 px-4 pb-3 ps-10">
        <li v-for="step in run.steps" :key="step.id" class="flex items-start gap-2 text-sm">
          <component :is="STATE_ICONS[step.state]" class="mt-0.5 size-4 shrink-0" :class="[STATE_TONES[step.state], step.state === 'running' && run.status === 'running' ? 'animate-spin' : '']" />
          <div class="min-w-0 flex-1">
            <p :class="step.state === 'skipped' ? 'muted' : ''"><bdi>{{ step.title }}</bdi> <span :class="step.state === 'waiting' ? 'text-xs text-amber-700 dark:text-amber-300' : 'sr-only'">{{ t(`routines.states.${step.state}`) }}</span></p>
            <p v-if="step.note && !step.reportId" class="muted line-clamp-3 text-xs"><bdi>{{ step.note }}</bdi></p>
          </div>
          <button v-if="step.reportId" class="btn !py-0.5 text-xs" @click="go(run, `/reports/${step.reportId}`)">{{ t('routines.openReport') }}</button>
        </li>
        <li v-if="run.conversationId"><button class="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" @click="go(run, `/chat?c=${run.conversationId}`)">{{ t('routines.openWork') }}</button></li>
      </ol>
    </div>
  </div>
</template>
