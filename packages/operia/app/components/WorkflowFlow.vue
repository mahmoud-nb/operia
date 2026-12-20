<script setup lang="ts">
import { AlertCircle, AlertTriangle, ArrowDown, ArrowUp, Copy, Flag, GitBranch, GripVertical, Plus, SlidersHorizontal, Trash2, UserCheck, X, Zap } from 'lucide-vue-next'

// Vue en flux d'un workflow : déclenchement → paramètres → étapes → livrables.
// Chaque bloc se sélectionne pour être modifié dans le panneau latéral ; les étapes
// se réordonnent par glisser-déposer (ou avec les flèches), s'insèrent entre deux
// blocs et se dupliquent. Une pause (validation de l'utilisateur) se pose sur le lien
// qui précède une étape ; une étape conditionnelle a un contour en pointillés.
const props = defineProps<{
  draft: { params: any[], steps: any[], deliverables: string[] }
  selected: string
  agents: any[]
  hooks: any[]
  issues: any[]
}>()
const emit = defineEmits<{
  select: [key: string]
  insert: [index: number]
  move: [from: number, to: number]
  remove: [index: number]
  duplicate: [index: number]
  toggleGate: [index: number]
}>()
const { t } = useI18n()

const TONES = ['bg-sky-500', 'bg-violet-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-teal-500', 'bg-indigo-500', 'bg-orange-500']
const agentOf = (slug: string) => props.agents.find(a => a.slug === slug)
const departments = computed(() => [...new Set(props.agents.map(a => a.department))])
const toneOf = (slug: string) => {
  const agent = agentOf(slug)
  return agent ? TONES[departments.value.indexOf(agent.department) % TONES.length] : 'bg-slate-400'
}
const stepIssues = (index: number) => props.issues.filter(i => i.step === index)
const levelOf = (index: number) => (stepIssues(index).some(i => i.level === 'error') ? 'error' : stepIssues(index).some(i => i.level === 'warning') ? 'warning' : '')
const generalIssues = computed(() => props.issues.filter(i => i.step === undefined && !['paramKey', 'paramDuplicate', 'paramLabel', 'unusedParam'].includes(i.code)))
const paramIssues = computed(() => props.issues.filter(i => ['paramKey', 'paramDuplicate', 'paramLabel', 'unusedParam'].includes(i.code)))
/** Marqueur à utiliser dans les textes : {{clé}}. */
const placeholder = (key: string) => `${'{'.repeat(2)}${key || '…'}${'}'.repeat(2)}`
const excerpt = (text: string) => text.replace(/\s+/g, ' ').slice(0, 140)
/** Condition d'une étape, en clair. */
function whenText(when: any): string {
  if (when?.type === 'param') {
    const key = placeholder(when.param)
    return when.op === 'equals'
      ? t('workflowEditor.control.whenEquals', { key, value: when.value || '…' })
      : t('workflowEditor.control.whenParam', { key, op: t(`workflowEditor.control.ops.${when.op}`) })
  }
  return when?.type === 'result' ? t('workflowEditor.control.whenResult', { text: excerpt(when.text || '…') }) : ''
}

// ── Glisser-déposer ──
const dragging = ref<number | null>(null)
const dropAt = ref<number | null>(null)
function onDragStart(event: DragEvent, index: number) {
  dragging.value = index
  event.dataTransfer?.setData('text/plain', String(index))
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}
function onDragOver(event: DragEvent, index: number) {
  if (dragging.value === null) return
  event.preventDefault()
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  dropAt.value = event.clientY < box.top + box.height / 2 ? index : index + 1
}
function onDrop() {
  if (dragging.value !== null && dropAt.value !== null) {
    const to = dropAt.value > dragging.value ? dropAt.value - 1 : dropAt.value
    if (to !== dragging.value) emit('move', dragging.value, to)
  }
  dragging.value = null
  dropAt.value = null
}
</script>

<template>
  <div class="mx-auto flex max-w-xl flex-col items-stretch">
    <!-- Déclenchement -->
    <button type="button" class="node" :class="selected === 'triggers' ? 'node-active' : ''" @click="emit('select', 'triggers')">
      <span class="node-icon bg-brand-500"><Zap class="size-4" /></span>
      <span class="min-w-0 flex-1">
        <span class="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{{ t('workflowEditor.nodes.trigger') }}</span>
        <span class="block text-sm">{{ t('workflowEditor.manual') }}</span>
        <span v-if="hooks.length" class="mt-1 flex flex-wrap gap-1">
          <span v-for="hook in hooks" :key="hook.id" class="badge" :class="hook.enabled ? '' : 'opacity-50'">{{ hookEventLabel(hook.event) }}</span>
        </span>
      </span>
    </button>
    <div class="connector" />

    <!-- Paramètres -->
    <button type="button" class="node" :class="selected === 'params' ? 'node-active' : ''" @click="emit('select', 'params')">
      <span class="node-icon bg-slate-500"><SlidersHorizontal class="size-4" /></span>
      <span class="min-w-0 flex-1">
        <span class="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{{ t('workflowEditor.nodes.params') }}</span>
        <span v-if="!draft.params.length" class="muted block text-sm">{{ t('workflowEditor.noParams') }}</span>
        <span v-else class="mt-1 flex flex-wrap gap-1">
          <code v-for="param in draft.params" :key="param.uid" class="rounded px-1.5 py-0.5 text-[11px]" style="background: var(--surface-2)" dir="ltr">{{ placeholder(param.key) }}{{ param.required ? ' *' : '' }}</code>
        </span>
      </span>
      <AlertCircle v-if="paramIssues.some(i => i.level === 'error')" class="size-4 shrink-0 text-red-500" />
      <AlertTriangle v-else-if="paramIssues.length" class="size-4 shrink-0 text-amber-500" />
    </button>

    <!-- Étapes -->
    <div class="connector-insert">
      <button type="button" class="insert" :title="t('workflowEditor.insertStep')" :aria-label="t('workflowEditor.insertAt', { n: 1 })" @click="emit('insert', 0)"><Plus class="size-3.5" /></button>
    </div>
    <template v-for="(step, index) in draft.steps" :key="step.uid">
      <div v-if="dropAt === index && dragging !== null" class="drop-line" />
      <!-- Pause avant l'étape : la mission attend la validation de l'utilisateur -->
      <template v-if="index > 0 && step.gate">
        <div class="gate">
          <button type="button" class="gate-body text-amber-800 dark:text-amber-200" :aria-label="t('workflowEditor.control.gateAria', { n: index + 1 })" @click="emit('select', `step:${step.uid}`)">
            <span class="gate-dot"><UserCheck class="size-3.5" /></span>
            {{ t('workflowEditor.control.gateBadge') }}
          </button>
          <button type="button" class="gate-remove" :title="t('workflowEditor.control.removeGate')" :aria-label="t('workflowEditor.control.removeGate')" @click="emit('toggleGate', index)"><X class="size-3" /></button>
        </div>
        <div class="connector" />
      </template>
      <div
        class="node group relative cursor-pointer"
        :class="[selected === `step:${step.uid}` ? 'node-active' : '', dragging === index ? 'opacity-40' : '', step.when?.type ? 'node-conditional' : '']"
        draggable="true"
        role="button"
        tabindex="0"
        :aria-label="t('workflowEditor.stepLabel', { n: index + 1, title: step.title || '…' })"
        @click="emit('select', `step:${step.uid}`)"
        @keydown.enter="emit('select', `step:${step.uid}`)"
        @dragstart="onDragStart($event, index)"
        @dragover="onDragOver($event, index)"
        @drop.prevent="onDrop"
        @dragend="dragging = null; dropAt = null"
      >
        <GripVertical class="muted mt-1 size-4 shrink-0 cursor-grab" />
        <span class="node-icon text-xs font-semibold" :class="toneOf(step.agent)">{{ index + 1 }}</span>
        <span class="min-w-0 flex-1">
          <span class="flex flex-wrap items-center gap-1.5">
            <span class="text-sm font-medium">{{ agentOf(step.agent)?.name ?? (step.agent || t('workflowEditor.noAgent')) }}</span>
            <span v-if="step.skill" class="badge !text-[10px]">{{ step.skill }}</span>
          </span>
          <span class="block text-sm" :class="step.title ? '' : 'muted italic'">{{ step.title || t('workflowEditor.untitledStep') }}</span>
          <span v-if="step.task" class="muted mt-0.5 line-clamp-2 block text-xs">{{ excerpt(step.task) }}</span>
          <span v-if="step.when?.type" class="condition mt-1 text-violet-700 dark:text-violet-300" dir="auto"><GitBranch class="mt-px size-3 shrink-0" /> <span class="min-w-0 line-clamp-2 break-words">{{ whenText(step.when) }}</span></span>
          <span v-if="stepIssues(index).length" class="mt-1 flex items-center gap-1 text-[11px]" :class="levelOf(index) === 'error' ? 'text-red-500' : levelOf(index) === 'warning' ? 'text-amber-600' : 'muted'">
            <AlertCircle v-if="levelOf(index) === 'error'" class="size-3" />
            <AlertTriangle v-else-if="levelOf(index) === 'warning'" class="size-3" />
            {{ t('workflowEditor.issueCount', { n: stepIssues(index).length }, stepIssues(index).length) }}
          </span>
        </span>
        <span class="flex shrink-0 flex-col gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
          <button type="button" class="tool" :disabled="index === 0" :aria-label="t('workflowEditor.moveUp')" @click.stop="emit('move', index, index - 1)"><ArrowUp class="size-3.5" /></button>
          <button type="button" class="tool" :disabled="index === draft.steps.length - 1" :aria-label="t('workflowEditor.moveDown')" @click.stop="emit('move', index, index + 1)"><ArrowDown class="size-3.5" /></button>
          <button type="button" class="tool" :aria-label="t('workflowEditor.duplicateStep')" @click.stop="emit('duplicate', index)"><Copy class="size-3.5" /></button>
          <button type="button" class="tool hover:!text-red-500" :aria-label="t('workflowEditor.removeStep')" @click.stop="emit('remove', index)"><Trash2 class="size-3.5" /></button>
        </span>
      </div>
      <div class="connector-insert">
        <button
          v-if="index < draft.steps.length - 1 && !draft.steps[index + 1].gate"
          type="button"
          class="insert add-gate absolute end-[calc(50%+1.25rem)]"
          :title="t('workflowEditor.control.addGate')"
          :aria-label="`${t('workflowEditor.control.addGate')} — ${t('workflowEditor.stepN', { n: index + 2 })}`"
          @click="emit('toggleGate', index + 1)"
        >
          <UserCheck class="size-3.5" />
        </button>
        <span v-if="index < draft.steps.length - 1" class="muted absolute start-[calc(50%+1.25rem)] text-[10px]">{{ t('workflowEditor.passed') }}</span>
        <button type="button" class="insert" :title="t('workflowEditor.insertStep')" :aria-label="t('workflowEditor.insertAt', { n: index + 2 })" @click="emit('insert', index + 1)"><Plus class="size-3.5" /></button>
      </div>
    </template>
    <div v-if="dropAt === draft.steps.length && dragging !== null" class="drop-line" />
    <p v-if="!draft.steps.length" class="muted -mt-1 mb-2 text-center text-xs">{{ t('workflowEditor.noSteps') }}</p>

    <!-- Livrables -->
    <button type="button" class="node" :class="selected === 'deliverables' ? 'node-active' : ''" @click="emit('select', 'deliverables')">
      <span class="node-icon bg-emerald-600"><Flag class="size-4" /></span>
      <span class="min-w-0 flex-1">
        <span class="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{{ t('workflowEditor.nodes.deliverables') }}</span>
        <span v-if="!draft.deliverables.filter((d: string) => d.trim()).length" class="muted block text-sm">{{ t('workflowEditor.noDeliverables') }}</span>
        <span v-else class="block text-sm">{{ draft.deliverables.filter((d: string) => d.trim()).join(' · ') }}</span>
      </span>
    </button>

    <p v-for="issue in generalIssues.filter(i => i.level === 'error')" :key="issue.code" class="mt-3 flex items-center gap-1.5 text-xs text-red-500">
      <AlertCircle class="size-3.5" /> {{ t(`workflowEditor.issues.${issue.code}`, issue.params ?? {}) }}
    </p>
  </div>
</template>

<style scoped>
.node {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  width: 100%;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--surface);
  text-align: start;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.node:hover { border-color: color-mix(in srgb, var(--color-brand-500, #6366f1) 60%, var(--border)); }
.node-active { border-color: var(--color-brand-500, #6366f1); box-shadow: 0 0 0 1px var(--color-brand-500, #6366f1); }
.node-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: 9999px;
  color: white;
}
.connector { width: 2px; height: 1.25rem; margin: 0 auto; background: var(--border); }
.connector-insert {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 2.25rem;
}
.connector-insert::before {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: calc(50% - 1px);
  width: 2px;
  background: var(--border);
}
.insert {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border: 1px solid var(--border);
  border-radius: 9999px;
  background: var(--surface);
  color: var(--muted);
  transition: all 0.15s;
}
.insert:hover { border-color: var(--color-brand-500, #6366f1); color: var(--color-brand-500, #6366f1); transform: scale(1.1); }
.tool { padding: 0.125rem; border-radius: 0.25rem; color: var(--muted); }
.tool:hover:not(:disabled) { background: var(--surface-2); color: var(--text); }
.tool:disabled { opacity: 0.3; }
.drop-line { height: 3px; margin: 0.25rem 0; border-radius: 9999px; background: var(--color-brand-500, #6366f1); }

/* Étape conditionnelle : contour en pointillés, condition en clair sous la consigne. */
.node-conditional { border-style: dashed; }
.condition { display: flex; align-items: flex-start; gap: 0.25rem; max-width: 100%; font-size: 11px; }

/* Pause avant une étape : pastille unie sur le lien, retirable d'un clic. */
.gate { display: flex; align-items: center; justify-content: center; gap: 0.125rem; }
.gate-body {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding-block: 0.25rem;
  padding-inline: 0.25rem 0.75rem;
  border: 1px solid color-mix(in srgb, #f59e0b 45%, var(--border));
  border-radius: 9999px;
  background: color-mix(in srgb, #f59e0b 10%, var(--surface));
  font-size: 0.75rem;
  font-weight: 500;
  transition: border-color 0.15s;
}
.gate-body:hover { border-color: #f59e0b; }
.gate-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 9999px;
  background: #f59e0b;
  color: white;
}
.gate-remove { padding: 0.25rem; border-radius: 9999px; color: var(--muted); }
.gate-remove:hover { background: var(--surface-2); color: #ef4444; }

/* Ajout d'une pause : au survol du lien (toujours visible sur écran tactile). */
.add-gate { position: absolute; opacity: 0; }
.add-gate:hover { border-color: #f59e0b; color: #d97706; }
.connector-insert:hover .add-gate,
.add-gate:focus-visible { opacity: 1; }
@media (hover: none) {
  .add-gate { opacity: 1; }
}
</style>
