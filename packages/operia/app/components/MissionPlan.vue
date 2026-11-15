<script setup lang="ts">
import { Check, ChevronDown, ChevronRight, Play, Trash2, X } from 'lucide-vue-next'

// Carte d'un plan de mission : étapes, agent choisi et raison du choix, validation.
const props = defineProps<{ mission: any, agents?: { slug: string, name: string }[] }>()
const emit = defineEmits<{ changed: [] }>()
const { api, toast } = useApp()

const busy = ref(false)
const open = ref<Record<string, boolean>>({})
const agentName = (slug: string) => props.agents?.find(a => a.slug === slug)?.name ?? slug
const editable = computed(() => props.mission.status === 'proposed')

async function act(action: 'approve' | 'cancel') {
  busy.value = true
  try {
    await api(`/missions/${props.mission.id}/${action}`, { method: 'POST' })
    toast(action === 'approve' ? 'Mission lancée : les agents se mettent au travail.' : 'Mission annulée.', 'success')
    emit('changed')
  }
  finally {
    busy.value = false
  }
}

async function removeStep(index: number) {
  const steps = props.mission.tasks
    .filter((_: any, i: number) => i !== index)
    .map((t: any) => ({ title: t.title, agent: t.agentSlug, skill: t.skillSlug, task: t.description, expected: t.expected, why: t.why }))
  if (!steps.length) return toast('Un plan doit garder au moins une étape.', 'error')
  await api(`/missions/${props.mission.id}/plan`, { method: 'PUT', body: { steps } })
  emit('changed')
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
        <p v-if="mission.rationale" class="mt-1 text-xs"><span class="muted">Stratégie :</span> {{ mission.rationale }}</p>
      </div>
      <div v-if="editable" class="flex shrink-0 gap-2">
        <button class="btn" :disabled="busy" @click="act('cancel')"><X class="size-4" /> Refuser</button>
        <button class="btn btn-primary" :disabled="busy" @click="act('approve')"><Play class="size-4" /> Valider et lancer</button>
      </div>
      <div v-else-if="mission.status === 'failed'" class="flex shrink-0 gap-2">
        <button class="btn" :disabled="busy" @click="act('cancel')">Abandonner</button>
        <button class="btn btn-primary" :disabled="busy" @click="act('approve')"><Play class="size-4" /> Relancer</button>
      </div>
      <button v-else-if="['running', 'approved'].includes(mission.status)" class="btn shrink-0" :disabled="busy" @click="act('cancel')">Interrompre</button>
    </div>

    <ol>
      <li v-for="(task, index) in mission.tasks" :key="task.id" class="row-sep">
        <div class="flex items-start gap-3 px-4 py-2.5">
          <span
            class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            :class="task.status === 'done' ? 'bg-emerald-500/15 text-emerald-600' : task.status === 'in_progress' ? 'bg-blue-500/15 text-blue-600' : task.status === 'failed' ? 'bg-red-500/15 text-red-600' : 'bg-slate-500/10 text-slate-500'"
          >
            <Check v-if="task.status === 'done'" class="size-3.5" />
            <span v-else>{{ Number(index) + 1 }}</span>
          </span>
          <button class="min-w-0 flex-1 text-left" @click="open[task.id] = !open[task.id]">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-sm font-medium">{{ task.title }}</span>
              <span class="badge">{{ agentName(task.agentSlug) }}</span>
              <span v-if="task.skillSlug" class="badge">skill · {{ task.skillSlug }}</span>
              <StatusBadge v-if="task.status === 'in_progress' || task.status === 'failed'" :status="task.status" />
            </div>
            <p v-if="task.why" class="muted mt-0.5 text-xs">Pourquoi cet agent : {{ task.why }}</p>
          </button>
          <button v-if="editable" class="btn btn-ghost !p-1.5" title="Retirer cette étape" @click="removeStep(Number(index))"><Trash2 class="size-3.5" /></button>
          <component :is="open[task.id] ? ChevronDown : ChevronRight" class="muted mt-1 size-4 shrink-0" />
        </div>
        <div v-if="open[task.id]" class="space-y-3 px-4 pb-4 pl-13">
          <div>
            <p class="label">Consigne donnée à l'agent</p>
            <p class="whitespace-pre-wrap text-sm">{{ task.description }}</p>
            <p v-if="task.expected" class="muted mt-1 text-xs">Attendu : {{ task.expected }}</p>
          </div>
          <div v-if="task.output" class="rounded-lg p-3" style="background: var(--surface-2)">
            <p class="label">Livrable</p>
            <Md :source="task.output" />
          </div>
        </div>
      </li>
    </ol>

    <div v-if="mission.deliverables?.length" class="row-sep px-4 py-2.5 text-xs">
      <span class="muted">Livrables attendus :</span> {{ mission.deliverables.join(' · ') }}
    </div>
  </div>
</template>
