<script setup lang="ts">
import { Play, Plus, Trash2, Zap } from 'lucide-vue-next'

// Hooks (événement → action, sans LLM) et workflows (plans de mission types).
const { api, currentId, toast } = useApp()

const tab = ref('hooks')
const data = ref<any>({ hooks: [], events: {}, actions: {}, log: [] })
const workflows = ref<any[]>([])
const creating = ref<any>(null)
const launching = ref<any>(null)
const params = ref<Record<string, string>>({})

const tabs = computed(() => [
  { id: 'hooks', label: 'Hooks', count: data.value.hooks.filter((h: any) => h.enabled).length },
  { id: 'workflows', label: 'Workflows', count: workflows.value.length },
  { id: 'log', label: 'Déclenchements récents' },
])
const DAYS = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']

async function load() {
  if (!currentId.value) return
  const [hooks, list] = await Promise.all([api('/hooks'), api('/workflows')])
  data.value = hooks
  workflows.value = list
}

async function toggle(hook: any) {
  await api(`/hooks/${hook.id}`, { method: 'PATCH', body: { enabled: !hook.enabled } })
  await load()
}

async function schedule(hook: any, key: 'day' | 'hour', value: string) {
  await api(`/hooks/${hook.id}`, { method: 'PATCH', body: { params: { ...hook.params, [key]: Number(value) } } })
  await load()
}

async function create() {
  const hook = creating.value
  const body: any = { event: hook.event, action: hook.action, params: {} }
  if (hook.action === 'workflow.propose') body.params = { workflow: hook.workflow, autoApprove: hook.autoApprove }
  if (hook.action === 'insight.create') body.params = { title: hook.title, detail: hook.detail, kind: 'opportunity' }
  if (hook.event.startsWith('schedule.')) Object.assign(body.params, { day: 1, hour: 8 })
  await api('/hooks', { method: 'POST', body })
  creating.value = null
  toast('Hook créé.', 'success')
  await load()
}

async function remove(hook: any) {
  await api(`/hooks/${hook.id}`, { method: 'DELETE' })
  await load()
}

function prepare(workflow: any) {
  params.value = Object.fromEntries(workflow.params.map((p: any) => [p.key, '']))
  launching.value = workflow
}

async function launch() {
  await api(`/workflows/${launching.value.id}/start`, { method: 'POST', body: { params: params.value } })
  launching.value = null
  toast('Plan proposé : validez-le dans la conversation.', 'success')
  navigateTo('/chat')
}

const clean = (title: string) => title.replace(/\s*:?\s*\{\{.*?\}\}/g, '')

onMounted(load)
watch(currentId, load)
useLive(['hook.'], load, 800)
</script>

<template>
  <div>
    <PageHeader title="Automatisations" subtitle="Les hooks sont le système nerveux : des déclencheurs déterministes qui réagissent aux événements sans demander au modèle de décider. Les workflows sont des plans de mission éprouvés, réutilisables.">
      <button v-if="tab === 'hooks'" class="btn btn-primary" @click="creating = { event: 'mission.completed', action: 'advisor.scan', workflow: workflows[0]?.id, autoApprove: false, title: '', detail: '' }"><Plus class="size-4" /> Nouveau hook</button>
    </PageHeader>
    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'hooks'">
      <div class="space-y-2">
        <div v-for="hook in data.hooks" :key="hook.id" class="card flex flex-wrap items-start gap-3 p-4" :class="hook.enabled ? '' : 'opacity-60'">
          <Zap class="mt-0.5 size-4 shrink-0" :class="hook.enabled ? 'text-brand-500' : 'muted'" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{{ hook.name }}</p>
            <p class="muted text-sm">{{ hook.description }}</p>
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span class="badge">Quand : {{ data.events[hook.event] ?? hook.event }}</span>
              <span class="muted">→</span>
              <span class="badge">{{ data.actions[hook.action]?.label ?? hook.action }}</span>
              <span v-if="hook.params?.workflow" class="badge">workflow · {{ hook.params.workflow }}</span>
              <span v-if="hook.params?.autoApprove" class="badge !bg-amber-500/15 !text-amber-700">lancement automatique</span>
              <template v-if="hook.event.startsWith('schedule.')">
                <label v-if="hook.event === 'schedule.weekly'" class="muted flex items-center gap-1">Jour
                  <select class="input !w-auto !py-0.5 text-xs" :value="hook.params.day ?? 1" @change="schedule(hook, 'day', ($event.target as HTMLSelectElement).value)">
                    <option v-for="n in 7" :key="n" :value="n">{{ DAYS[n] }}</option>
                  </select>
                </label>
                <label class="muted flex items-center gap-1">Heure
                <select class="input !w-auto !py-0.5 text-xs" :value="hook.params.hour ?? 8" @change="schedule(hook, 'hour', ($event.target as HTMLSelectElement).value)">
                  <option v-for="n in 24" :key="n" :value="n - 1">{{ n - 1 }} h</option>
                </select>
                </label>
              </template>
              <span class="muted ml-1">{{ hook.runs }} déclenchement(s)<template v-if="hook.lastRunAt"> · dernier {{ timeAgo(hook.lastRunAt) }}</template></span>
            </div>
          </div>
          <label class="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm"><input type="checkbox" :checked="hook.enabled" @change="toggle(hook)"> Actif</label>
          <button v-if="hook.origin === 'custom'" class="btn btn-ghost !p-1.5" aria-label="Supprimer" @click="remove(hook)"><Trash2 class="size-4" /></button>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'workflows'">
      <div class="grid gap-3 md:grid-cols-2">
        <div v-for="workflow in workflows" :key="workflow.id" class="card flex flex-col p-4" :class="workflow.available ? '' : 'opacity-60'">
          <p class="text-sm font-semibold">{{ clean(workflow.title) }}</p>
          <p class="muted mt-1 text-sm">{{ workflow.description }}</p>
          <ol class="mt-3 flex-1 space-y-1 text-xs">
            <li v-for="(step, index) in workflow.steps" :key="index" class="flex gap-2">
              <span class="muted">{{ Number(index) + 1 }}.</span>
              <span>{{ clean(step.title) }} <span class="muted">— {{ step.agent }}{{ step.skill ? ` · ${step.skill}` : '' }}</span></span>
            </li>
          </ol>
          <div class="mt-3 flex items-center justify-between">
            <span class="muted text-xs">{{ workflow.deliverables.join(' · ') }}</span>
            <button class="btn shrink-0" :disabled="!workflow.available" :title="workflow.available ? '' : 'Les agents requis ne sont pas activés'" @click="prepare(workflow)"><Play class="size-4" /> Préparer</button>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <EmptyState v-if="!data.log.length" title="Aucun déclenchement" />
      <div v-else class="card">
        <div v-for="entry in data.log" :key="entry.id" class="flex items-start gap-3 px-4 py-2.5 not-first:row-sep">
          <span class="muted w-28 shrink-0 text-xs">{{ formatDate(entry.createdAt) }}</span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ entry.payload.name }}</p>
            <p class="muted text-xs">Sur « {{ data.events[entry.payload.on] ?? entry.payload.on }} » — {{ entry.payload.result }}</p>
          </div>
          <StatusBadge :label="entry.payload.ok ? 'OK' : 'Échec'" :tone="entry.payload.ok ? 'green' : 'red'" />
        </div>
      </div>
    </template>

    <Modal :open="Boolean(creating)" size="md" title="Nouveau hook" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div>
          <label class="label">Quand cet événement se produit</label>
          <select v-model="creating.event" class="input"><option v-for="(label, id) in data.events" :key="id" :value="id">{{ label }}</option></select>
        </div>
        <div>
          <label class="label">Exécuter cette action</label>
          <select v-model="creating.action" class="input"><option v-for="(action, id) in data.actions" :key="id" :value="id">{{ action.label }}</option></select>
          <p class="muted mt-1 text-xs">{{ data.actions[creating.action]?.description }}</p>
        </div>
        <template v-if="creating.action === 'workflow.propose'">
          <div>
            <label class="label">Workflow</label>
            <select v-model="creating.workflow" class="input"><option v-for="workflow in workflows" :key="workflow.id" :value="workflow.id">{{ clean(workflow.title) }}</option></select>
          </div>
          <label class="flex items-start gap-2 text-sm"><input v-model="creating.autoApprove" type="checkbox" class="mt-1"> <span>Lancer sans attendre ma validation <span class="muted block text-xs">Le plan s'exécute seul (consomme des tokens). Les actions externes restent soumises à validation.</span></span></label>
        </template>
        <template v-if="creating.action === 'insight.create'">
          <div><label class="label">Titre du conseil</label><input v-model="creating.title" class="input" placeholder="Variables possibles : {{name}}, {{title}}"></div>
          <div><label class="label">Détail</label><input v-model="creating.detail" class="input"></div>
        </template>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">Annuler</button>
        <button class="btn btn-primary" @click="create">Créer</button>
      </template>
    </Modal>

    <Modal :open="Boolean(launching)" size="md" :title="launching ? clean(launching.title) : ''" @close="launching = null">
      <p class="muted mb-3 text-sm">{{ launching?.description }}</p>
      <div v-for="param in launching?.params" :key="param.key" class="mb-3">
        <label class="label">{{ param.label }}<span v-if="param.required"> *</span></label>
        <input v-model="params[param.key]" class="input">
      </div>
      <p class="muted text-xs">Le plan vous sera présenté pour validation avant tout lancement.</p>
      <template #footer>
        <button class="btn" @click="launching = null">Annuler</button>
        <button class="btn btn-primary" @click="launch">Préparer le plan</button>
      </template>
    </Modal>
  </div>
</template>
