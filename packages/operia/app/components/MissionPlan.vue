<script setup lang="ts">
import { Check, ChevronDown, ChevronRight, GitBranch, Play, SkipForward, Square, Trash2, UserCheck, Wallet, X } from 'lucide-vue-next'

// Carte d'un plan de mission : étapes, agent choisi et raison du choix, validation.
// Contrôle de l'exécution : une pause avant une étape attend votre décision (continuer,
// avec une consigne facultative, ou arrêter) ; une étape conditionnelle peut être ignorée.
const props = defineProps<{ mission: any, agents?: { slug: string, name: string }[] }>()
const emit = defineEmits<{ changed: [] }>()
const { api, toast } = useApp()
const { t } = useI18n()
const { uncovered } = useLicense()

const busy = ref(false)
const note = ref('')
const open = ref<Record<string, boolean>>({})
const agentName = (slug: string) => props.agents?.find(a => a.slug === slug)?.name ?? slug
const editable = computed(() => props.mission.status === 'proposed')
/** En pause sans étape à valider : le budget du mois est atteint, ou la licence ne couvre pas ce business. */
const onHold = computed(() => props.mission.status === 'waiting' && !props.mission.tasks?.some((task: any) => task.status === 'waiting'))

/** Point de validation d'une étape (le plus récent) : état et consigne donnée. */
const checkpoints = computed<any[]>(() => props.mission.checkpoints ?? (props.mission.approvals ?? []).filter((a: any) => a.type === 'checkpoint'))
const checkpointOf = (task: any) => checkpoints.value.filter(c => c.taskId === task.id).at(-1)

// En pause : le dernier livrable obtenu est déplié pour être relu tout de suite.
watch(() => props.mission.tasks?.findIndex((task: any) => task.status === 'waiting'), (index) => {
  if (index === undefined || index < 1) return
  const previous = props.mission.tasks.slice(0, index).filter((task: any) => task.status === 'done').at(-1)
  if (previous) open.value[previous.id] = true
}, { immediate: true })

const TOASTS = { approve: 'launched', cancel: 'cancelled', continue: 'continued', stop: 'stopped' } as const
async function act(action: keyof typeof TOASTS) {
  busy.value = true
  try {
    const withNote = action === 'continue' || action === 'stop'
    await api(`/missions/${props.mission.id}/${action}`, { method: 'POST', ...(withNote ? { body: { note: note.value } } : {}) })
    toast(t(`components.mission.${TOASTS[action]}`), 'success')
    note.value = ''
    emit('changed')
  }
  finally {
    busy.value = false
  }
}

async function removeStep(index: number) {
  const steps = props.mission.tasks
    .filter((_: any, i: number) => i !== index)
    .map((task: any) => ({ title: task.title, agent: task.agentSlug, skill: task.skillSlug, task: task.description, expected: task.expected, why: task.why, gate: task.gate, condition: task.condition }))
  if (!steps.length) return toast(t('components.mission.keepOneStep'), 'error')
  await api(`/missions/${props.mission.id}/plan`, { method: 'PUT', body: { steps } })
  emit('changed')
}

function bulletClass(status: string): string {
  if (status === 'done') return 'bg-emerald-500/15 text-emerald-600'
  if (status === 'in_progress') return 'bg-blue-500/15 text-blue-600'
  if (status === 'failed') return 'bg-red-500/15 text-red-600'
  if (status === 'waiting') return 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
  return 'bg-slate-500/10 text-slate-500'
}
</script>

<template>
  <div class="card overflow-hidden">
    <div class="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-semibold">{{ mission.title }}</span>
          <StatusBadge :status="mission.status" />
        </div>
        <p v-if="mission.objective" class="muted mt-1 text-sm">{{ mission.objective }}</p>
        <p v-if="mission.rationale" class="mt-1 text-xs"><span class="muted">{{ t('components.mission.strategy') }}</span> {{ mission.rationale }}</p>
      </div>
      <div v-if="editable" class="flex shrink-0 gap-2">
        <button v-if="can('contributor')" class="btn" :disabled="busy" @click="act('cancel')"><X class="size-4" /> {{ t('components.mission.reject') }}</button>
        <button v-if="can('contributor')" class="btn btn-primary" :disabled="busy" @click="act('approve')"><Play class="size-4 rtl:rotate-180" /> {{ t('components.mission.approve') }}</button>
      </div>
      <div v-else-if="mission.status === 'failed'" class="flex shrink-0 gap-2">
        <button v-if="can('contributor')" class="btn" :disabled="busy" @click="act('cancel')">{{ t('components.mission.abandon') }}</button>
        <button v-if="can('contributor')" class="btn btn-primary" :disabled="busy" @click="act('approve')"><Play class="size-4 rtl:rotate-180" /> {{ t('components.mission.relaunch') }}</button>
      </div>
      <button v-else-if="['running', 'approved'].includes(mission.status)" v-show="can('contributor')" class="btn shrink-0" :disabled="busy" @click="act('cancel')">{{ t('components.mission.interrupt') }}</button>
    </div>

    <div v-if="onHold" class="row-sep flex flex-wrap items-center gap-3 px-4 py-3" style="background: color-mix(in srgb, #f59e0b 6%, var(--surface))">
      <Wallet class="size-5 shrink-0 text-amber-600" />
      <div class="min-w-48 flex-1">
        <p class="text-sm font-medium">{{ t(uncovered ? 'license.missionTitle' : 'components.mission.budgetTitle') }}</p>
        <p class="muted text-xs">{{ t(uncovered ? 'license.missionHint' : 'components.mission.budgetHint') }}</p>
      </div>
      <button v-if="can('contributor')" class="btn" :disabled="busy" @click="act('cancel')">{{ t('components.mission.stop') }}</button>
      <NuxtLink v-if="!uncovered" to="/journal?tab=costs" class="btn">{{ t('components.mission.budgetOpen') }}</NuxtLink>
      <NuxtLink v-else-if="can('admin')" to="/settings?tab=license" class="btn">{{ t('license.open') }}</NuxtLink>
      <button v-if="can('contributor')" class="btn btn-primary" :disabled="busy" @click="act('approve')"><Play class="size-4 rtl:rotate-180" /> {{ t('components.mission.resume') }}</button>
    </div>

    <ol>
      <template v-for="(task, index) in mission.tasks" :key="task.id">
        <!-- Pause avant l'étape -->
        <li v-if="task.gate && Number(index) > 0" class="row-sep px-4 py-2.5">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white"><UserCheck class="size-3.5" /></span>
            <span class="font-medium">{{ t('components.mission.gate') }}</span>
            <template v-if="checkpointOf(task)?.status === 'executed' || checkpointOf(task)?.status === 'approved'">
              <span class="badge !bg-emerald-500/10 !text-emerald-700 dark:!text-emerald-300"><Check class="me-0.5 inline size-3" />{{ t('components.mission.gatePassed') }}</span>
              <span v-if="checkpointOf(task)?.note" class="muted w-full ps-8" dir="auto">{{ t('components.mission.gateNote', { note: checkpointOf(task).note }) }}</span>
            </template>
            <span v-else-if="checkpointOf(task)?.status === 'rejected' && mission.status === 'cancelled'" class="badge">{{ t('components.mission.gateStopped') }}</span>
          </div>
          <div v-if="task.status === 'waiting' && mission.status === 'waiting'" class="mt-2.5 space-y-2.5 rounded-lg border p-3 sm:ms-8" style="border-color: color-mix(in srgb, #f59e0b 45%, var(--border)); background: color-mix(in srgb, #f59e0b 6%, var(--surface))">
            <div>
              <p class="text-sm font-medium">{{ t('components.mission.waitingTitle', { n: Number(index) + 1, step: task.title }) }}</p>
              <p class="muted mt-0.5 text-xs">{{ t('components.mission.waitingHint') }}</p>
            </div>
            <div>
              <label class="label" :for="`checkpoint-note-${mission.id}`">{{ t('components.mission.noteLabel') }}</label>
              <textarea :id="`checkpoint-note-${mission.id}`" v-model="note" class="input" rows="2" dir="auto" :placeholder="t('components.mission.notePlaceholder')" />
            </div>
            <div class="flex flex-wrap justify-end gap-2">
              <button v-if="can('contributor')" class="btn justify-center whitespace-nowrap max-sm:flex-1" :disabled="busy" @click="act('stop')"><Square class="size-3.5" /> {{ t('components.mission.stop') }}</button>
              <button v-if="can('manager')" class="btn btn-primary justify-center whitespace-nowrap max-sm:flex-1" :disabled="busy" @click="act('continue')"><Play class="size-4 rtl:rotate-180" /> {{ t('components.mission.continue') }}</button>
            </div>
          </div>
        </li>

        <li class="row-sep">
          <div class="flex items-start gap-3 px-4 py-2.5" :class="task.status === 'skipped' ? 'opacity-60' : ''">
            <span class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold" :class="bulletClass(task.status)">
              <Check v-if="task.status === 'done'" class="size-3.5" />
              <SkipForward v-else-if="task.status === 'skipped'" class="size-3.5 rtl:rotate-180" />
              <span v-else>{{ Number(index) + 1 }}</span>
            </span>
            <button class="min-w-0 flex-1 text-start" @click="open[task.id] = !open[task.id]">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="text-sm font-medium" :class="task.status === 'skipped' ? 'line-through' : ''">{{ task.title }}</span>
                <span class="badge">{{ agentName(task.agentSlug) }}</span>
                <span v-if="task.skillSlug" class="badge">{{ skillLabel(task.skillSlug) }}</span>
                <StatusBadge v-if="['in_progress', 'failed', 'waiting', 'skipped'].includes(task.status)" :status="task.status" />
              </div>
              <p v-if="task.condition" class="mt-0.5 flex items-start gap-1 text-xs text-violet-700 dark:text-violet-300" dir="auto"><GitBranch class="mt-px size-3 shrink-0" /> {{ t('components.mission.condition', { condition: task.condition }) }}</p>
              <p v-if="task.status === 'skipped' && task.output" class="muted mt-0.5 text-xs" dir="auto">{{ t('components.mission.skipped', { reason: task.output }) }}</p>
              <p v-if="task.why" class="muted mt-0.5 text-xs">{{ t('components.mission.why', { why: task.why }) }}</p>
            </button>
            <button v-if="editable" v-show="can('contributor')" class="btn btn-ghost !p-1.5" :title="t('components.mission.removeStep')" :aria-label="t('components.mission.removeStep')" @click="removeStep(Number(index))"><Trash2 class="size-3.5" /></button>
            <component :is="open[task.id] ? ChevronDown : ChevronRight" class="muted mt-1 size-4 shrink-0" :class="open[task.id] ? '' : 'rtl:rotate-180'" />
          </div>
          <div v-if="open[task.id]" class="space-y-3 px-4 pb-4 ps-13">
            <div>
              <p class="label">{{ t('components.mission.instruction') }}</p>
              <p class="whitespace-pre-wrap text-sm">{{ task.description }}</p>
              <p v-if="task.expected" class="muted mt-1 text-xs">{{ t('components.mission.expected', { expected: task.expected }) }}</p>
            </div>
            <div v-if="task.output && task.status !== 'skipped'" class="rounded-lg p-3" style="background: var(--surface-2)">
              <p class="label">{{ t('components.mission.deliverable') }}</p>
              <Md :source="task.output" dir="auto" />
            </div>
          </div>
        </li>
      </template>
    </ol>

    <div v-if="mission.deliverables?.length" class="row-sep px-4 py-2.5 text-xs">
      <span class="muted">{{ t('components.mission.deliverables') }}</span> {{ mission.deliverables.join(' · ') }}
    </div>
  </div>
</template>
