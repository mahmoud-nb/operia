<script setup lang="ts">
import { Download, FileText, LoaderCircle, Palette, Plus, Repeat, Trash2 } from 'lucide-vue-next'

// Rapports d'activité : un document clair à remettre au client, fait des seuls chiffres
// enregistrés. Un clic crée le rapport du mois ; les textes se retouchent ensuite.
const { api, currentId } = useApp()
const { t } = useI18n()
const { licensed } = useLicense()
const { confirm } = useConfirm()
const { making, download } = useReportPdf()
const route = useRoute()

const PERIODS = ['month', 'last_month', 'week', 'quarter', 'custom'] as const
const data = ref<{ items: any[], pdf: boolean } | null>(null)
const creating = ref<{ period: string, from: string, to: string } | null>(null)
const busy = ref(false)
const branding = ref(false)
const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

async function load() {
  if (!currentId.value) return
  data.value = await api('/reports')
}

/** En tout début de mois, le rapport utile est celui du mois écoulé. */
function start() {
  const now = new Date()
  creating.value = { period: now.getDate() <= 7 ? 'last_month' : 'month', from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) }
}

async function create() {
  busy.value = true
  try {
    const report = await api('/reports', { method: 'POST', body: creating.value })
    creating.value = null
    await navigateTo(`/reports/${report.id}`)
  }
  finally {
    busy.value = false
  }
}

async function remove(report: any) {
  if (!(await confirm({ title: t('reports.delete.title'), text: t('reports.delete.text', { title: report.title }), label: t('reports.delete.label'), danger: true }))) return
  await api(`/reports/${report.id}`, { method: 'DELETE' })
  await load()
}

onMounted(async () => {
  await load()
  if (route.query.new) start()
})
// Ouvert aussi depuis la recherche. Au premier chargement, le rôle n'est connu qu'un instant après la page.
watch(() => Boolean(route.query.brand) && can('admin'), (value) => { if (value) branding.value = true }, { immediate: true })
watch(branding, (shown) => { if (!shown && route.query.brand) void navigateTo('/reports', { replace: true }) })
watch(currentId, load)
useLive(['report.'], load, 400)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.reports')" :subtitle="t('reports.subtitle')">
      <button v-if="can('admin')" class="btn" @click="branding = true"><Palette class="size-4" /> {{ t('reports.brand.action') }}</button>
      <NuxtLink v-if="can('manager')" to="/routines/new?template=client_report" class="btn"><Repeat class="size-4" /> {{ t('reports.automate') }}</NuxtLink>
      <button v-if="can('contributor')" class="btn btn-primary" @click="start"><Plus class="size-4" /> {{ t('reports.create') }}</button>
    </PageHeader>

    <PageSkeleton v-if="!data" />
    <EmptyState v-else-if="!data.items.length" :title="t('reports.empty.title')" :text="t('reports.empty.text')">
      <button v-if="can('contributor')" class="btn btn-primary" @click="start"><Plus class="size-4" /> {{ t('reports.create') }}</button>
    </EmptyState>
    <div v-else class="card">
      <div v-for="report in data.items" :key="report.id" class="not-first:row-sep flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-[var(--surface-2)]">
        <NuxtLink :to="`/reports/${report.id}`" class="flex min-w-0 flex-1 basis-60 items-center gap-3">
          <FileText class="size-5 shrink-0 text-brand-500" />
          <span class="min-w-0">
            <span class="block truncate text-sm font-medium"><bdi>{{ report.title }}</bdi></span>
            <span class="muted block text-xs"><bdi>{{ report.range }}</bdi> · {{ t('reports.measured', { date: formatDate(report.measuredAt) }) }}</span>
          </span>
        </NuxtLink>
        <span v-if="report.origin === 'routine'" class="badge">{{ t('reports.fromRoutine') }}</span>
        <StatusBadge v-if="report.simulated" :label="t('reports.simulated')" tone="violet" />
        <span class="flex items-center gap-1">
          <button v-if="data.pdf && licensed('pdf')" class="btn !py-1 text-xs" :disabled="Boolean(making)" @click="download(report.id)"><component :is="making === report.id ? LoaderCircle : Download" class="size-3.5" :class="making === report.id ? 'animate-spin' : ''" /> PDF</button>
          <button v-if="can('contributor')" class="btn btn-ghost btn-icon" :aria-label="t('reports.delete.label')" :title="t('reports.delete.label')" @click="remove(report)"><Trash2 class="size-4" /></button>
        </span>
      </div>
    </div>

    <LicenseNotice v-if="data?.items.length" feature="pdf" class="mt-4" />
    <BrandEditor v-model:open="branding" />

    <Modal :open="Boolean(creating)" size="sm" :title="t('reports.new.title')" @close="creating = null">
      <div v-if="creating" class="space-y-4">
        <fieldset>
          <legend class="label">{{ t('reports.new.period') }}</legend>
          <label v-for="period in PERIODS" :key="period" class="flex min-h-9 items-center gap-2 text-sm"><input v-model="creating.period" type="radio" :value="period"> {{ t(`reports.periods.${period}`) }}</label>
        </fieldset>
        <div v-if="creating.period === 'custom'" class="grid grid-cols-2 gap-3">
          <div><label class="label" for="report-from">{{ t('reports.new.from') }}</label><input id="report-from" v-model="creating.from" type="date" class="input" :max="creating.to"></div>
          <div><label class="label" for="report-to">{{ t('reports.new.to') }}</label><input id="report-to" v-model="creating.to" type="date" class="input" :min="creating.from"></div>
        </div>
        <p class="muted text-xs">{{ t('reports.new.hint') }}</p>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="create">{{ t('reports.new.submit') }}</button>
      </template>
    </Modal>
  </div>
</template>
