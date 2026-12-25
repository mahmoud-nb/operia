<script setup lang="ts">
import { Check, Play, Plus, Trash2 } from 'lucide-vue-next'

// Roadmap par horizon : maintenant / ensuite / plus tard. Une tâche assignée à un
// agent peut être lancée directement ; les autres sont pour l'utilisateur.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()

const tasks = ref<any[]>([])
const agents = ref<any[]>([])
const showDone = ref(false)
const editing = ref<any>(null)

const HORIZONS = ['now', 'next', 'later']
const PRIORITIES = [1, 2, 3]

const visible = (horizon: string) => tasks.value.filter(task => (task.horizon || 'next') === horizon && (showDone.value || !['done', 'cancelled'].includes(task.status)))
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
  if (!task.title.trim()) return toast(t('tasks.titleRequired'), 'error')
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
  toast(t('dashboard.plan.started', { agent: agentName(task.agentSlug) }), 'success')
  await load()
}

async function remove(task: any) {
  if (!(await confirm({ title: t('confirms.task.title', { name: task.title }), text: t('confirms.task.text'), label: t('confirms.task.label'), danger: true }))) return
  await api(`/tasks/${task.id}`, { method: 'DELETE' })
  editing.value = null
  await load()
}

// Tâche désignée par une autre page (?task=…) : ouverte dès que la liste est chargée.
const route = useRoute()
const router = useRouter()
function openRequested() {
  const task = tasks.value.find(item => item.id === route.query.task)
  if (!task) return
  edit(task)
  router.replace({ query: {} })
}
watch(() => route.query.task, openRequested)
onMounted(async () => {
  await load()
  openRequested()
})
watch(currentId, load)
useLive(['task.', 'mission.', 'roadmap.', 'business.activated'], load, 400)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.tasks')" :subtitle="t('tasks.subtitle')">
      <label class="flex items-center gap-2 text-sm"><input v-model="showDone" type="checkbox"> {{ t('tasks.showDone') }}</label>
    </PageHeader>

    <div class="grid gap-4 lg:grid-cols-3">
      <section v-for="horizon in HORIZONS" :key="horizon" class="rounded-xl p-3" style="background: var(--surface-2)">
        <div class="mb-3 flex items-center justify-between px-1">
          <div>
            <h2 class="text-sm font-semibold">{{ t(`horizons.${horizon}.label`) }}</h2>
            <p class="muted text-xs">{{ t(`horizons.${horizon}.hint`) }}</p>
          </div>
          <button v-if="can('contributor')" class="btn btn-ghost !p-1.5" :aria-label="t('tasks.addIn', { horizon: t(`horizons.${horizon}.label`) })" @click="create(horizon)"><Plus class="size-4" /></button>
        </div>
        <p v-if="!visible(horizon).length" class="muted px-1 py-4 text-center text-xs">{{ t('tasks.nothing') }}</p>
        <div class="space-y-2">
          <div v-for="task in visible(horizon)" :key="task.id" class="card p-3" :class="task.status === 'done' ? 'opacity-60' : ''">
            <button class="block w-full text-start" @click="edit(task)">
              <p class="text-sm font-medium" :class="task.status === 'done' ? 'line-through' : ''">{{ task.title }}</p>
              <p v-if="task.description" class="muted mt-0.5 line-clamp-2 text-xs">{{ task.description }}</p>
            </button>
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              <span class="badge">{{ task.agentSlug ? agentName(task.agentSlug) : t('app.you') }}</span>
              <span v-if="task.priority === 1" class="badge !bg-red-500/10 !text-red-600">{{ t('tasks.highPriority') }}</span>
              <StatusBadge v-if="task.status !== 'todo'" :status="task.status" />
              <span v-if="task.status === 'done' && task.completedAt" class="badge">{{ t('dashboard.plan.doneOn', { date: formatDay(task.completedAt) }) }}</span>
              <span v-else-if="task.dueDate && task.status !== 'done'" class="badge" :class="isLate(task) ? '!bg-red-500/10 !text-red-600' : ''">{{ isLate(task) ? t('dashboard.plan.late', { date: formatDay(task.dueDate) }) : t('tasks.dueOn', { date: formatDay(task.dueDate) }) }}</span>
              <span class="flex-1" />
              <button v-if="task.agentSlug && !task.missionId && task.status === 'todo'" v-show="can('contributor')" class="btn !px-2 !py-1 text-xs" @click="run(task)"><Play class="size-3.5 rtl:rotate-180" /> {{ t('actions.run') }}</button>
              <button v-else-if="!task.agentSlug && task.status !== 'done'" v-show="can('contributor')" class="btn !px-2 !py-1 text-xs" @click="setStatus(task, 'done')"><Check class="size-3.5" /> {{ t('tasks.done') }}</button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <Modal :open="Boolean(editing)" size="md" :title="editing?.id ? t('tasks.editTitle') : t('tasks.newTitle')" @close="editing = null">
      <div v-if="editing" class="space-y-3">
        <div><label class="label" for="task-title">{{ t('tasks.fields.title') }}</label><input id="task-title" v-model="editing.title" class="input"></div>
        <div><label class="label" for="task-description">{{ t('tasks.fields.description') }}</label><textarea id="task-description" v-model="editing.description" class="input" rows="3" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="task-owner">{{ t('dashboard.plan.owner') }}</label>
            <select id="task-owner" v-model="editing.agentSlug" class="input">
              <option value="">{{ t('app.you') }}</option>
              <option v-for="agent in agents" :key="agent.slug" :value="agent.slug">{{ agent.name }}</option>
            </select>
          </div>
          <div>
            <label class="label" for="task-horizon">{{ t('tasks.fields.horizon') }}</label>
            <select id="task-horizon" v-model="editing.horizon" class="input">
              <option v-for="horizon in HORIZONS" :key="horizon" :value="horizon">{{ t(`horizons.${horizon}.label`) }}</option>
            </select>
          </div>
          <div>
            <label class="label" for="task-priority">{{ t('tasks.fields.priority') }}</label>
            <select id="task-priority" v-model.number="editing.priority" class="input">
              <option v-for="priority in PRIORITIES" :key="priority" :value="priority">{{ t(`priorities.${priority}`) }}</option>
            </select>
          </div>
          <div>
            <label class="label" for="task-due">{{ t('tasks.fields.due') }}</label>
            <input id="task-due" v-model="editing.dueDate" type="date" class="input">
          </div>
        </div>
        <p v-if="editing.completedAt" class="muted text-xs">{{ t('tasks.completedOn', { date: formatDay(editing.completedAt) }) }}</p>
        <div v-if="editing.output" class="rounded-lg p-3" style="background: var(--surface-2)">
          <p class="label">{{ t('components.mission.deliverable') }}</p><Md :source="editing.output" />
        </div>
      </div>
      <template #footer>
        <button v-if="editing?.id" v-show="can('contributor')" class="btn btn-ghost me-auto text-red-500" @click="remove(editing)"><Trash2 class="size-4" /> {{ t('actions.delete') }}</button>
        <button class="btn" @click="editing = null">{{ t('actions.cancel') }}</button>
        <button v-if="can('contributor')" class="btn btn-primary" @click="save">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </div>
</template>
