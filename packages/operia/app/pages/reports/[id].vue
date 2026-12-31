<script setup lang="ts">
import { ArrowLeft, Check, Download, LoaderCircle, Palette, Printer, RefreshCw } from 'lucide-vue-next'

// Un rapport : ses textes et ses sections à gauche, le document tel qu'il sera remis à
// droite. Chaque modification est enregistrée et l'aperçu se met à jour.
const { api, toast } = useApp()
const { t } = useI18n()
const { licensed } = useLicense()
const route = useRoute()
const { making, download } = useReportPdf()

const id = String(route.params.id)
const report = ref<any>(null)
const form = reactive({ title: '', author: '', intro: '', next: '' })
const version = ref(0)
const saving = ref(false)
const refreshing = ref(false)
const branding = ref(false)
const frame = ref<HTMLIFrameElement | null>(null)
const height = ref(900)
let timer: ReturnType<typeof setTimeout> | null = null

function show(value: any) {
  report.value = { ...report.value, ...value }
  Object.assign(form, { title: value.title, author: value.author, intro: value.intro, next: value.next })
  version.value++
}

async function save(body: Record<string, any>) {
  saving.value = true
  try {
    const value = await api(`/reports/${id}`, { method: 'PATCH', body })
    report.value = { ...report.value, ...value }
    version.value++
  }
  finally {
    saving.value = false
  }
}

const changes = () => Object.fromEntries((['title', 'author', 'intro', 'next'] as const).filter(key => form[key] !== report.value[key] && (key !== 'title' || form.title.trim())).map(key => [key, form[key]]))
function typed() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(flush, 700)
}
async function flush() {
  if (timer) clearTimeout(timer)
  timer = null
  const body = report.value ? changes() : {}
  if (Object.keys(body).length) await save(body)
}

async function toggle(section: any) {
  await flush()
  await save({ sections: report.value.sections.filter((item: any) => (item.id === section.id ? !item.shown : item.shown)).map((item: any) => item.id) })
}

async function refresh() {
  await flush()
  refreshing.value = true
  try {
    show(await api(`/reports/${id}/refresh`, { method: 'POST' }))
    toast(t('reports.refreshed'), 'success')
  }
  finally {
    refreshing.value = false
  }
}

/** L'aperçu prend la hauteur du document : une seule barre de défilement. */
function fit() {
  const page = frame.value?.contentDocument?.documentElement
  if (page) height.value = Math.max(480, page.scrollHeight)
}

async function print() {
  await flush()
  frame.value?.contentWindow?.focus()
  frame.value?.contentWindow?.print()
}
async function pdf() {
  await flush()
  if (!(await download(id))) report.value.pdf = false
}

onMounted(async () => show(await api(`/reports/${id}`)))
onBeforeUnmount(() => { void flush() })
</script>

<template>
  <div>
    <NuxtLink to="/reports" class="muted mb-3 inline-flex items-center gap-1 text-sm hover:underline"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('nav.reports') }}</NuxtLink>
    <PageSkeleton v-if="!report" />
    <template v-else>
      <PageHeader :title="report.title" :subtitle="t('reports.measured', { date: formatDate(report.measuredAt) })">
        <button v-if="can('contributor')" class="btn" :disabled="refreshing" @click="refresh"><RefreshCw class="size-4" :class="refreshing ? 'animate-spin' : ''" /> {{ t('reports.refresh') }}</button>
        <button class="btn" :class="report.pdf && licensed('pdf') ? '' : 'btn-primary'" @click="print"><Printer class="size-4" /> {{ t('reports.print') }}</button>
        <button v-if="report.pdf && licensed('pdf')" class="btn btn-primary" :disabled="Boolean(making)" @click="pdf"><component :is="making ? LoaderCircle : Download" class="size-4" :class="making ? 'animate-spin' : ''" /> {{ making ? t('reports.making') : t('reports.download') }}</button>
      </PageHeader>
      <LicenseNotice feature="pdf" class="mb-5" />

      <div class="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div class="space-y-5 lg:sticky lg:top-20">
          <section class="card space-y-4 p-4">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">{{ t('reports.texts') }}</h2>
              <span class="muted flex items-center gap-1 text-xs" role="status"><template v-if="saving">{{ t('reports.saving') }}</template><template v-else><Check class="size-3.5" /> {{ t('reports.saved') }}</template></span>
            </div>
            <div><label class="label" for="report-title">{{ t('reports.fields.title') }}</label><input id="report-title" v-model="form.title" class="input" dir="auto" @input="typed"></div>
            <div><label class="label" for="report-author">{{ t('reports.fields.author') }}</label><input id="report-author" v-model="form.author" class="input" dir="auto" :placeholder="t('reports.fields.authorPlaceholder')" @input="typed"></div>
            <div><label class="label" for="report-intro">{{ t('reports.fields.intro') }}</label><textarea id="report-intro" v-model="form.intro" class="input" rows="6" dir="auto" @input="typed" /></div>
            <div>
              <label class="label" for="report-next">{{ t('reports.fields.next') }}</label><textarea id="report-next" v-model="form.next" class="input" rows="5" dir="auto" @input="typed" />
              <p class="muted mt-1 text-xs">{{ t('reports.fields.nextHint') }}</p>
            </div>
          </section>
          <section class="card p-4">
            <h2 class="text-sm font-semibold">{{ t('reports.sectionsTitle') }}</h2>
            <label v-for="section in report.sections" :key="section.id" class="mt-1 flex min-h-9 items-center gap-2 text-sm" :class="section.count ? '' : 'muted'">
              <input type="checkbox" :checked="section.shown" :disabled="saving" @change="toggle(section)">
              <span class="flex-1">{{ t(`reports.sections.${section.id}`) }}</span>
              <span v-if="!section.count" class="text-xs">{{ t('reports.nothing') }}</span>
            </label>
            <p class="muted mt-2 text-xs">{{ t('reports.sectionsHint') }}</p>
          </section>
          <button v-if="can('admin')" class="btn w-full justify-center" @click="branding = true"><Palette class="size-4" /> {{ t('reports.brand.action') }}</button>
        </div>

        <div class="card overflow-hidden bg-white">
          <iframe ref="frame" :key="version" :src="`/api/reports/${id}/view`" class="block w-full border-0" :style="{ height: `${height}px` }" sandbox="allow-same-origin allow-modals" :title="t('reports.preview')" @load="fit" />
        </div>
      </div>
      <BrandEditor v-model:open="branding" @saved="version++" />
    </template>
  </div>
</template>
