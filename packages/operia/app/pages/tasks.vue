<script setup lang="ts">
import { Check, Play, Plus, Trash2 } from 'lucide-vue-next'

// Roadmap par horizon : maintenant / ensuite / plus tard. Une tâche assignée à un
// agent peut être lancée directement ; les autres sont pour l'utilisateur.
const { api, currentId, toast } = useApp()

const tasks = ref<any[]>([])
const agents = ref<any[]>([])
const showDone = ref(false)
const editing = ref<any>(null)

const HORIZONS = [
  { id: 'now', label: 'Maintenant', hint: 'Ce mois-ci' },
  { id: 'next', label: 'Ensuite', hint: 'Ce trimestre' },
  { id: 'later', label: 'Plus tard', hint: 'À garder en vue' },
]
const PRIORITY: Record<number, string> = { 1: 'Haute', 2: 'Normale', 3: 'Basse' }

const visible = (horizon: string) => tasks.value.filter(t => (t.horizon || 'next') === horizon && (showDone.value || !['done', 'cancelled'].includes(t.status)))
const agentName = (slug: string) => agents.value.find(a => a.slug === slug)?.name ?? slug

async function load() {
  if (!currentId.value) return
  const [list, agentData] = await Promise.all([api('/tasks'), api('/agents')])
  tasks.value = list
  agents.value = agentData.agents.filter((a: any) => a.enabled && a.slug !== 'orchestrator')
}

function create(horizon: string) {
  editing.value = { id: null, title: '', description: '', agentSlug: '', priority: 2, horizon, dueDate: '' }
}

function edit(task: any) {
  // Le champ date attend « AAAA-MM-JJ ».
  editing.value = { ...task, dueDate: task.dueDate ? String(task.dueDate).slice(0, 10) : '' }
}

const isLate = (task: any) => task.status !== 'done' && task.dueDate && new Date(task.dueDate).getTime() < Date.now() - 86_400_000

async function save() {
  const task = editing.value
  if (!task.title.trim()) return toast('Donnez un titre à la tâche.', 'error')
  if (task.id) await api(`/tasks/${task.id}`, { method: 'PATCH', body: task })
  else await api('/tasks', { method: 'POST', body: task })
  editing.value = null
  await load()
}

async function setStatus(task: any, status: string) {
  await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status } })
  await load()
}

async function run(task: any) {
  await api(`/tasks/${task.id}/run`, { method: 'POST' })
  toast(`${agentName(task.agentSlug)} démarre : suivez l'avancement dans le centre d'activité.`, 'success')
  await load()
}

async function remove(task: any) {
  await api(`/tasks/${task.id}`, { method: 'DELETE' })
  editing.value = null
  await load()
}

onMounted(load)
watch(currentId, load)
useLive(['task.', 'mission.', 'roadmap.', 'business.activated'], load, 400)
</script>

<template>
  <div>
    <PageHeader title="Roadmap & tâches" subtitle="Le plan de travail du business. Les chantiers confiés à un agent se lancent d'un clic ; ceux qui vous reviennent se cochent une fois faits.">
      <label class="flex items-center gap-2 text-sm"><input v-model="showDone" type="checkbox"> Afficher les tâches terminées</label>
    </PageHeader>

    <div class="grid gap-4 lg:grid-cols-3">
      <section v-for="horizon in HORIZONS" :key="horizon.id" class="rounded-xl p-3" style="background: var(--surface-2)">
        <div class="mb-3 flex items-center justify-between px-1">
          <div>
            <h2 class="text-sm font-semibold">{{ horizon.label }}</h2>
            <p class="muted text-xs">{{ horizon.hint }}</p>
          </div>
          <button class="btn btn-ghost !p-1.5" :aria-label="`Ajouter une tâche (${horizon.label})`" @click="create(horizon.id)"><Plus class="size-4" /></button>
        </div>
        <p v-if="!visible(horizon.id).length" class="muted px-1 py-4 text-center text-xs">Rien de prévu.</p>
        <div class="space-y-2">
          <div v-for="task in visible(horizon.id)" :key="task.id" class="card p-3" :class="task.status === 'done' ? 'opacity-60' : ''">
            <button class="block w-full text-left" @click="edit(task)">
              <p class="text-sm font-medium" :class="task.status === 'done' ? 'line-through' : ''">{{ task.title }}</p>
              <p v-if="task.description" class="muted mt-0.5 line-clamp-2 text-xs">{{ task.description }}</p>
            </button>
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              <span class="badge">{{ task.agentSlug ? agentName(task.agentSlug) : 'Vous' }}</span>
              <span v-if="task.priority === 1" class="badge !bg-red-500/10 !text-red-600">Priorité haute</span>
              <StatusBadge v-if="task.status !== 'todo'" :status="task.status" />
              <span v-if="task.status === 'done' && task.completedAt" class="badge">Faite le {{ formatDay(task.completedAt) }}</span>
              <span v-else-if="task.dueDate && task.status !== 'done'" class="badge" :class="isLate(task) ? '!bg-red-500/10 !text-red-600' : ''">{{ isLate(task) ? 'En retard' : 'Échéance' }} · {{ formatDay(task.dueDate) }}</span>
              <span class="flex-1" />
              <button v-if="task.agentSlug && !task.missionId && task.status === 'todo'" class="btn !px-2 !py-1 text-xs" @click="run(task)"><Play class="size-3.5" /> Lancer</button>
              <button v-else-if="!task.agentSlug && task.status !== 'done'" class="btn !px-2 !py-1 text-xs" @click="setStatus(task, 'done')"><Check class="size-3.5" /> Fait</button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <Modal :open="Boolean(editing)" size="md" :title="editing?.id ? 'Modifier la tâche' : 'Nouvelle tâche'" @close="editing = null">
      <div v-if="editing" class="space-y-3">
        <div><label class="label">Titre</label><input v-model="editing.title" class="input"></div>
        <div><label class="label">Description</label><textarea v-model="editing.description" class="input" rows="3" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label">Responsable</label>
            <select v-model="editing.agentSlug" class="input">
              <option value="">Vous</option>
              <option v-for="agent in agents" :key="agent.slug" :value="agent.slug">{{ agent.name }}</option>
            </select>
          </div>
          <div>
            <label class="label">Horizon</label>
            <select v-model="editing.horizon" class="input">
              <option v-for="horizon in HORIZONS" :key="horizon.id" :value="horizon.id">{{ horizon.label }}</option>
            </select>
          </div>
          <div>
            <label class="label">Priorité</label>
            <select v-model.number="editing.priority" class="input">
              <option v-for="(label, value) in PRIORITY" :key="value" :value="Number(value)">{{ label }}</option>
            </select>
          </div>
          <div>
            <label class="label" for="task-due">Échéance prévue</label>
            <input id="task-due" v-model="editing.dueDate" type="date" class="input">
          </div>
        </div>
        <p v-if="editing.completedAt" class="muted text-xs">Réalisée le {{ formatDay(editing.completedAt) }}.</p>
        <div v-if="editing.output" class="rounded-lg p-3" style="background: var(--surface-2)">
          <p class="label">Livrable</p><Md :source="editing.output" />
        </div>
      </div>
      <template #footer>
        <button v-if="editing?.id" class="btn btn-ghost mr-auto text-red-500" @click="remove(editing)"><Trash2 class="size-4" /> Supprimer</button>
        <button class="btn" @click="editing = null">Annuler</button>
        <button class="btn btn-primary" @click="save">Enregistrer</button>
      </template>
    </Modal>
  </div>
</template>
