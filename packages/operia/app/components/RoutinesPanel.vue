<script setup lang="ts">
import { ArrowRight, CalendarClock, Building2, Pencil, Play } from 'lucide-vue-next'

// Onglet « Routines » des automatisations : celles du business, les globales, les
// modèles prêts à l'emploi et les derniers passages.
const { api, currentId, toast } = useApp()
const { t } = useI18n()
const { rhythm, scope } = useRoutines()
const { confirmEnable } = useRoutineSwitch()

const data = ref<any>(null)
const busy = ref('')
const groups = computed(() => [
  { id: 'own', items: (data.value?.items ?? []).filter((item: any) => item.scope === 'business') },
  { id: 'global', items: (data.value?.items ?? []).filter((item: any) => item.scope !== 'business') },
].filter(group => group.items.length))

async function load() {
  if (!currentId.value) return
  data.value = await api('/routines')
}

async function toggle(routine: any) {
  if (!routine.enabled && !(await confirmEnable(routine))) {
    // La case revient à son état : rien n'a changé.
    data.value = { ...data.value, items: [...data.value.items] }
    return load()
  }
  await api(`/routines/${routine.id}`, { method: 'PATCH', body: { enabled: !routine.enabled } })
  toast(t(routine.enabled ? 'routines.disabledToast' : 'routines.enabledToast'), 'success')
  await load()
}

async function run(routine: any) {
  busy.value = routine.id
  try {
    const { started, busy: waiting } = await api(`/routines/${routine.id}/run`, { method: 'POST' })
    toast(waiting ? t('routines.startedSome', { n: started, busy: waiting }) : t('routines.started'), 'success')
    await load()
  }
  finally {
    busy.value = ''
  }
}

onMounted(load)
watch(currentId, load)
useLive(['routine.', 'approval.', 'mission.', 'task.'], load, 600)
</script>

<template>
  <PageSkeleton v-if="!data" />
  <div v-else class="space-y-7">
    <EmptyState v-if="!data.items.length" :title="t('routines.empty.title')" :text="t('routines.empty.text')" />

    <section v-for="group in groups" :key="group.id">
      <h2 v-if="groups.length > 1 || group.id === 'global'" class="mb-2 text-sm font-semibold">{{ t(`routines.groups.${group.id}`) }}</h2>
      <div class="space-y-2">
        <article v-for="routine in group.items" :key="routine.id" class="card p-4">
          <div class="flex flex-wrap items-start gap-3">
            <div class="min-w-0 flex-1 basis-64">
              <NuxtLink :to="`/routines/${routine.id}`" class="text-sm font-semibold hover:underline" dir="auto">{{ routine.name }}</NuxtLink>
              <p v-if="routine.description" class="muted text-sm"><bdi>{{ routine.description }}</bdi></p>
            </div>
            <div class="flex items-center gap-2">
              <label v-if="routine.every !== 'manual'" class="flex cursor-pointer items-center gap-1.5 text-sm"><input :disabled="!can('manager')" type="checkbox" :checked="routine.enabled" @change="toggle(routine)"> {{ t('status.enabled') }}</label>
              <NuxtLink :to="`/routines/${routine.id}`" class="btn btn-ghost btn-icon" :aria-label="t('actions.edit')" :title="t('actions.edit')"><Pencil class="size-4" /></NuxtLink>
              <button v-if="can('contributor')" class="btn" :disabled="Boolean(busy) || routine.active > 0" @click="run(routine)"><Play class="size-4 rtl:rotate-180" /> {{ t('routines.runNow') }}</button>
            </div>
          </div>
          <ol class="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2 text-xs">
            <li v-for="(step, index) in routine.steps" :key="step.id" class="flex items-center gap-1.5">
              <ArrowRight v-if="Number(index) > 0" class="muted size-3 rtl:rotate-180" />
              <span class="badge max-w-64"><component :is="STEP_ICONS[stepKind(step)]" class="size-3.5 shrink-0" /> <span class="truncate" dir="auto">{{ step.title }}</span></span>
            </li>
          </ol>
          <div class="muted mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span class="flex items-center gap-1.5"><CalendarClock class="size-3.5" /> {{ rhythm(routine) }}<template v-if="routine.next"> · {{ t('routines.next', { date: formatDate(routine.next) }) }}</template><template v-else-if="routine.every !== 'manual'"> · {{ t('routines.off') }}</template></span>
            <span v-if="routine.scope !== 'business'" class="flex min-w-0 items-center gap-1.5"><Building2 class="size-3.5 shrink-0" /> <span class="truncate">{{ scope(routine) }}</span></span>
            <span v-if="routine.averageCost">{{ t('routines.averageCost', { cost: formatCost(routine.averageCost) }) }}</span>
            <span v-if="routine.last" class="flex items-center gap-1.5">{{ t('routines.last', { time: timeAgo(routine.last.createdAt) }) }} <StatusBadge :status="routine.last.status" :label="routine.last.status === 'queued' ? t('routines.queued') : undefined" /></span>
          </div>
        </article>
      </div>
    </section>

    <section v-if="data.runs.length">
      <h2 class="mb-2 text-sm font-semibold">{{ t('routines.recent') }}</h2>
      <RoutineRuns :runs="data.runs" @changed="load" />
    </section>

    <section>
      <h2 class="text-sm font-semibold">{{ t('routines.ready.title') }}</h2>
      <p class="muted mb-3 text-sm">{{ t('routines.ready.text') }}</p>
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <NuxtLink v-for="template in data.templates" :key="template.id" :to="`/routines/new?template=${template.id}`" class="card lm-lift flex flex-col p-4">
          <p class="text-sm font-semibold">{{ template.name }}</p>
          <p class="muted mt-1 flex-1 text-sm">{{ template.description }}</p>
          <p class="mt-3 flex items-center gap-2 text-xs"><component :is="STEP_ICONS[stepKind(step)]" v-for="(step, index) in template.steps" :key="index" class="size-4 text-brand-500" /> <span class="muted">{{ rhythm(template) }}</span></p>
        </NuxtLink>
      </div>
    </section>
  </div>
</template>
