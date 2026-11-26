<script setup lang="ts">
import { AlertTriangle, ArrowRightLeft, Check, Loader2, RefreshCw } from 'lucide-vue-next'

// Base de données du workspace : SQLite intégrée par défaut, PostgreSQL ou MySQL / MariaDB
// sur un serveur. Changer de base copie les données (ou reprend une base Operia
// existante) puis bascule sans redémarrage ; la base d'origine n'est pas modifiée.
type Kind = 'postgresql' | 'mysql' | 'sqlite'

const { api, toast, refresh } = useApp()
const { t, locale } = useI18n()

const KINDS: Kind[] = ['postgresql', 'mysql', 'sqlite']
const PORTS: Record<Exclude<Kind, 'sqlite'>, number> = { postgresql: 5432, mysql: 3306 }

const info = ref<any>(null)
const editing = ref(false)
const kind = ref<Kind>('postgresql')
const byUrl = ref(false)
const form = reactive({ host: 'localhost', port: '', database: 'operia', user: '', password: '', ssl: false, url: '', file: 'operia.db' })
const testing = ref(false)
const result = ref<any>(null)
const confirm = ref<'' | 'copy' | 'use'>('')
const transfer = ref<any>(null)
let poll: ReturnType<typeof setTimeout> | undefined

const kindLabel = (value: string) => t(`settings.database.kinds.${value}.label`)
const running = computed(() => transfer.value?.state === 'running')
// Issue d'un transfert : affichée s'il a été suivi sur cette page, ou s'il a échoué récemment.
const followed = ref(false)
const showTransfer = computed(() => {
  const status = transfer.value
  if (!status || status.state === 'idle') return false
  if (running.value || followed.value) return true
  return status.state === 'failed' && Date.now() - new Date(status.finishedAt ?? 0).getTime() < 30 * 60_000
})

const location = computed(() => {
  const where = info.value?.location ?? {}
  if (info.value?.dialect === 'sqlite') return where.file
  return `${where.user ? `${where.user}@` : ''}${where.host}:${where.port}/${where.database}${where.schema ? ` (${where.schema})` : ''}`
})

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return '—'
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return new Intl.NumberFormat(locale.value, { style: 'unit', unit: units[unit], unitDisplay: 'short', maximumFractionDigits: unit > 1 ? 1 : 0 }).format(value)
}

/** Adresse de connexion construite à partir du formulaire (jamais affichée avec le mot de passe). */
function targetUrl(): string {
  if (kind.value === 'sqlite') return `file:${form.file.trim() || 'operia.db'}`
  if (byUrl.value) return form.url.trim()
  const scheme = kind.value === 'postgresql' ? 'postgresql' : 'mysql'
  const user = form.user.trim()
  const auth = user ? `${encodeURIComponent(user)}${form.password ? `:${encodeURIComponent(form.password)}` : ''}@` : ''
  const port = form.port.trim() || String(PORTS[kind.value])
  const ssl = form.ssl ? (kind.value === 'postgresql' ? '?sslmode=require' : '?ssl=true') : ''
  return `${scheme}://${auth}${form.host.trim() || 'localhost'}:${port}/${encodeURIComponent(form.database.trim())}${ssl}`
}

const canTest = computed(() => {
  if (kind.value === 'sqlite') return true
  if (byUrl.value) return Boolean(form.url.trim())
  return Boolean(form.database.trim() && form.user.trim())
})

async function load() {
  info.value = await api('/database')
  transfer.value = info.value.transfer
  if (running.value) follow()
}

function openEditor() {
  editing.value = true
  result.value = null
  // Depuis un serveur, le retour le plus courant est SQLite ; depuis SQLite, PostgreSQL.
  kind.value = info.value?.dialect === 'sqlite' ? 'postgresql' : 'sqlite'
}

function cancel() {
  editing.value = false
  result.value = null
  form.password = ''
}

watch([kind, byUrl, () => ({ ...form })], () => {
  result.value = null
}, { deep: true })

async function test() {
  testing.value = true
  try {
    result.value = await api('/database/test', { method: 'POST', body: { url: targetUrl() } })
  }
  finally {
    testing.value = false
  }
}

async function start(mode: 'copy' | 'use') {
  confirm.value = ''
  transfer.value = await api('/database/switch', { method: 'POST', body: { url: targetUrl(), mode } })
  follow()
}

function follow() {
  followed.value = true
  clearTimeout(poll)
  poll = setTimeout(async () => {
    transfer.value = await api('/database/transfer', { silent: true }).catch(() => transfer.value)
    if (running.value) return follow()
    if (transfer.value?.state === 'done') {
      toast(t('settings.database.switched', { target: transfer.value.target }), 'success')
      cancel()
      await Promise.all([load(), refresh()])
    }
    else if (transfer.value?.state === 'failed') {
      toast(t('settings.database.failed'), 'error')
    }
  }, 600)
}

const progress = computed(() => {
  const p = transfer.value?.progress
  return p?.total ? Math.min(100, Math.round((p.copied / p.total) * 100)) : 0
})

onMounted(load)
onBeforeUnmount(() => clearTimeout(poll))
</script>

<template>
  <div v-if="info" class="space-y-5">
    <section class="card max-w-3xl p-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="max-w-xl">
          <h2 class="text-sm font-semibold">{{ t('settings.database.title') }}</h2>
          <p class="muted mt-1 text-sm">{{ t('settings.database.hint') }}</p>
        </div>
        <button v-if="!editing" class="btn" type="button" :disabled="info.locked || running" @click="openEditor">
          <ArrowRightLeft class="size-4" /> {{ t('settings.database.change') }}
        </button>
      </div>
      <dl class="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt class="muted text-xs">{{ t('settings.database.engine') }}</dt>
          <dd class="font-medium">{{ info.version || kindLabel(info.dialect) }}<span v-if="info.dialect === 'sqlite'" class="muted font-normal"> · {{ t('settings.database.builtIn') }}</span></dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('settings.database.location') }}</dt>
          <dd><code class="break-all text-xs" dir="ltr">{{ location }}</code></dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('settings.database.content') }}</dt>
          <dd>{{ t('settings.database.rows', { rows: formatNumber(info.rows, 0) }, info.rows) }} · {{ t('settings.database.businesses', { n: info.businesses }, info.businesses) }} · {{ formatBytes(info.size) }}</dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('settings.database.migrations') }}</dt>
          <dd>
            <template v-if="info.migrations.pending">{{ t('settings.database.migrationsPending', { n: info.migrations.pending }, info.migrations.pending) }}</template>
            <template v-else>{{ t('settings.database.migrationsUpToDate') }}</template>
            <span class="muted text-xs" dir="ltr"> · {{ info.migrations.latest }}</span>
          </dd>
        </div>
        <div class="sm:col-span-2">
          <dt class="muted text-xs">{{ t('settings.database.source') }}</dt>
          <dd>{{ t(`settings.database.sources.${info.source}`) }}</dd>
        </div>
      </dl>
      <p v-if="info.locked" class="mt-4 flex gap-2 rounded-lg px-3 py-2 text-xs text-amber-700 dark:text-amber-400" style="background: var(--surface-2)">
        <AlertTriangle class="size-4 shrink-0" /> {{ t('settings.database.lockedHint') }}
      </p>
      <p v-else-if="info.dialect === 'sqlite'" class="muted mt-4 text-xs">{{ t('settings.database.sqliteHint') }}</p>
      <p v-else class="muted mt-4 text-xs">{{ t('settings.database.serverHint') }}</p>
    </section>

    <!-- Transfert en cours ou terminé -->
    <section v-if="showTransfer" class="card max-w-3xl p-5" aria-live="polite">
      <template v-if="running">
        <p class="flex items-center gap-2 text-sm font-semibold"><Loader2 class="size-4 animate-spin" /> {{ t('settings.database.transferring', { target: transfer.target }) }}</p>
        <p class="muted mt-1 text-sm">{{ t(`settings.database.steps.${transfer.step || 'migrate'}`) }}</p>
        <div v-if="transfer.step === 'copy' && transfer.progress" class="mt-3">
          <div class="h-2 overflow-hidden rounded-full" style="background: var(--surface-2)" role="progressbar" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100">
            <div class="h-full rounded-full bg-brand-500 transition-all" :style="{ width: `${progress}%` }" />
          </div>
          <p class="muted mt-1 text-xs">{{ t('settings.database.copied', { copied: formatNumber(transfer.progress.copied, 0), total: formatNumber(transfer.progress.total, 0) }) }}</p>
        </div>
      </template>
      <p v-else-if="transfer.state === 'done'" class="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400"><Check class="size-4" /> {{ t('settings.database.switched', { target: transfer.target }) }}</p>
      <div v-else-if="transfer.state === 'failed'" class="text-sm">
        <p class="flex items-center gap-2 font-semibold text-red-600 dark:text-red-400"><AlertTriangle class="size-4" /> {{ t('settings.database.failed') }}</p>
        <p class="muted mt-1 break-words text-xs" dir="auto">{{ transfer.error }}</p>
      </div>
    </section>

    <!-- Changer de base -->
    <section v-if="editing && !running" class="card max-w-3xl p-5">
      <h2 class="text-sm font-semibold">{{ t('settings.database.changeTitle') }}</h2>
      <p class="muted mt-1 text-sm">{{ t('settings.database.changeHint') }}</p>

      <div class="mt-4 grid gap-2 sm:grid-cols-3" role="radiogroup" :aria-label="t('settings.database.engine')">
        <button
          v-for="item in KINDS"
          :key="item"
          type="button"
          role="radio"
          :aria-checked="kind === item"
          class="rounded-lg border px-4 py-3 text-start transition"
          :class="kind === item ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'"
          @click="kind = item"
        >
          <span class="flex items-center justify-between gap-2 text-sm font-semibold">{{ kindLabel(item) }} <Check v-if="kind === item" class="size-4 shrink-0 text-brand-600" /></span>
          <span class="muted mt-0.5 block text-xs">{{ t(`settings.database.kinds.${item}.hint`) }}</span>
        </button>
      </div>

      <div v-if="kind === 'sqlite'" class="mt-4">
        <label class="label" for="db-file">{{ t('settings.database.file') }}</label>
        <input id="db-file" v-model="form.file" class="input max-w-sm font-mono text-xs" dir="ltr" placeholder="operia.db">
        <p class="muted mt-1 text-xs">{{ t('settings.database.fileHint') }}</p>
      </div>

      <template v-else>
        <div class="mt-4 flex gap-4 text-sm">
          <label class="flex items-center gap-2"><input v-model="byUrl" type="radio" :value="false"> {{ t('settings.database.byFields') }}</label>
          <label class="flex items-center gap-2"><input v-model="byUrl" type="radio" :value="true"> {{ t('settings.database.byUrl') }}</label>
        </div>
        <div v-if="byUrl" class="mt-3">
          <label class="label" for="db-url">{{ t('settings.database.url') }}</label>
          <input id="db-url" v-model="form.url" type="password" class="input font-mono text-xs" dir="ltr" autocomplete="off" :placeholder="kind === 'postgresql' ? 'postgresql://user:password@host:5432/operia' : 'mysql://user:password@host:3306/operia'">
          <p class="muted mt-1 text-xs">{{ t('settings.database.urlHint') }}</p>
        </div>
        <div v-else class="mt-3 grid gap-3 sm:grid-cols-6">
          <div class="sm:col-span-4">
            <label class="label" for="db-host">{{ t('settings.database.host') }}</label>
            <input id="db-host" v-model="form.host" class="input" dir="ltr" placeholder="localhost">
          </div>
          <div class="sm:col-span-2">
            <label class="label" for="db-port">{{ t('settings.database.port') }}</label>
            <input id="db-port" v-model="form.port" class="input" dir="ltr" inputmode="numeric" :placeholder="String(PORTS[kind])">
          </div>
          <div class="sm:col-span-2">
            <label class="label" for="db-name">{{ t('settings.database.name') }}</label>
            <input id="db-name" v-model="form.database" class="input" dir="ltr">
          </div>
          <div class="sm:col-span-2">
            <label class="label" for="db-user">{{ t('settings.database.user') }}</label>
            <input id="db-user" v-model="form.user" class="input" dir="ltr" autocomplete="off">
          </div>
          <div class="sm:col-span-2">
            <label class="label" for="db-password">{{ t('settings.database.password') }}</label>
            <input id="db-password" v-model="form.password" type="password" class="input" dir="ltr" autocomplete="new-password">
          </div>
          <label class="flex items-center gap-2 text-sm sm:col-span-6"><input v-model="form.ssl" type="checkbox"> {{ t('settings.database.ssl') }}</label>
          <p class="muted text-xs sm:col-span-6">{{ t('settings.database.serverRequirements') }}</p>
        </div>
      </template>

      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <button class="btn btn-ghost" type="button" @click="cancel">{{ t('actions.cancel') }}</button>
        <button class="btn" type="button" :disabled="!canTest || testing" @click="test">
          <Loader2 v-if="testing" class="size-4 animate-spin" /><RefreshCw v-else class="size-4" /> {{ t('settings.database.test') }}
        </button>
      </div>

      <div v-if="result" class="mt-4 rounded-lg p-3 text-sm" style="background: var(--surface-2)" aria-live="polite">
        <template v-if="!result.ok">
          <p class="flex gap-2 font-medium text-red-600 dark:text-red-400"><AlertTriangle class="mt-0.5 size-4 shrink-0" /> {{ result.message }}</p>
          <p v-if="result.error?.detail && result.error.detail !== result.message" class="muted mt-1 break-words text-xs" dir="ltr">{{ result.error.detail }}</p>
        </template>
        <p v-else-if="result.same">{{ t('settings.database.same') }}</p>
        <template v-else-if="result.state === 'empty'">
          <p class="flex gap-2 text-emerald-700 dark:text-emerald-400"><Check class="mt-0.5 size-4 shrink-0" /> {{ t('settings.database.okEmpty', { version: result.version }) }}</p>
          <div class="mt-3 flex justify-end"><button class="btn btn-primary" type="button" @click="confirm = 'copy'">{{ t('settings.database.copy') }}</button></div>
        </template>
        <template v-else-if="result.state === 'operia'">
          <p class="flex gap-2"><Check class="mt-0.5 size-4 shrink-0 text-emerald-600" /> {{ t('settings.database.okOperia', { version: result.version, businesses: result.businesses, rows: formatNumber(result.rows ?? 0, 0) }) }}</p>
          <p class="muted mt-1 text-xs">{{ t('settings.database.useHint') }}</p>
          <div class="mt-3 flex justify-end"><button class="btn btn-primary" type="button" @click="confirm = 'use'">{{ t('settings.database.use') }}</button></div>
        </template>
        <p v-else class="flex gap-2 text-amber-700 dark:text-amber-400"><AlertTriangle class="mt-0.5 size-4 shrink-0" /> {{ t('settings.database.okOther', { version: result.version }) }}</p>
      </div>
    </section>

    <Modal :open="Boolean(confirm)" size="md" :title="confirm === 'use' ? t('settings.database.confirmUseTitle') : t('settings.database.confirmCopyTitle', { kind: kindLabel(kind) })" @close="confirm = ''">
      <ul class="list-disc space-y-2 ps-5 text-sm">
        <template v-if="confirm === 'copy'">
          <li>{{ t('settings.database.confirmCopy1') }}</li>
          <li>{{ t('settings.database.confirmCopy2') }}</li>
          <li>{{ t('settings.database.confirmKeep') }}</li>
        </template>
        <template v-else>
          <li>{{ t('settings.database.confirmUse1') }}</li>
          <li>{{ t('settings.database.confirmKeep') }}</li>
          <li>{{ t('settings.database.confirmUseKeys') }}</li>
        </template>
        <li>{{ t('settings.database.confirmSecret') }}</li>
      </ul>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="confirm = ''">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" type="button" @click="start(confirm || 'copy')">{{ confirm === 'use' ? t('settings.database.use') : t('settings.database.copy') }}</button>
      </template>
    </Modal>
  </div>
</template>
