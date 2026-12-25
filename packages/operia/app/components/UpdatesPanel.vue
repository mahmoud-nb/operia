<script setup lang="ts">
import { AlertTriangle, ArrowDownToLine, Check, Copy, Loader2, RefreshCw, RotateCcw, Undo2 } from 'lucide-vue-next'

// Version d'Operia : dernière version publiée, installation en un clic dans un workspace
// (sinon la commande à lancer), redémarrage, nouveautés et retour à la version précédente.
const { api, toast, refresh } = useApp()
const { t } = useI18n()

const info = ref<any>(null)
const checking = ref(false)
const confirm = ref<'' | 'update' | 'rollback'>('')
const restarting = ref(false)
let poll: ReturnType<typeof setTimeout> | undefined

const job = computed(() => info.value?.job ?? { state: 'idle' })
const installing = computed(() => job.value.state === 'running')
const target = computed(() => confirm.value === 'rollback' ? info.value?.updatedFrom?.from : info.value?.latest)

async function load() {
  info.value = await api('/updates')
  if (installing.value) follow()
}

async function check() {
  checking.value = true
  try {
    info.value = await api('/updates/check', { method: 'POST' })
    if (info.value.error) toast(info.value.error === 'offline' ? t('settings.updates.offline') : t('settings.updates.checkFailed', { error: info.value.error }), 'error')
  }
  finally {
    checking.value = false
  }
  await refresh()
}

async function setAuto(auto: boolean) {
  info.value = await api('/updates/settings', { method: 'PUT', body: { auto } })
}

async function install() {
  const version = target.value
  confirm.value = ''
  await api('/updates/install', { method: 'POST', body: { version } })
  await load()
  follow()
}

function follow() {
  clearTimeout(poll)
  poll = setTimeout(async () => {
    const state = await api('/updates/job', { silent: true }).catch(() => null)
    if (state && info.value) info.value.job = state
    if (state?.state === 'running') return follow()
    if (state?.state === 'done') toast(t('settings.updates.installed', { version: state.version }), 'success')
    else if (state?.state === 'failed') toast(t('settings.updates.installFailed'), 'error')
  }, 1000)
}

/** Redémarrage par la ligne de commande, puis rechargement de l'interface une fois le serveur revenu. */
async function restart() {
  restarting.value = true
  try {
    await api('/updates/restart', { method: 'POST' })
  }
  catch {
    restarting.value = false
    return
  }
  await new Promise(resolve => setTimeout(resolve, 1500))
  for (let i = 0; i < 120; i++) {
    const ok = await $fetch('/api/session').then(() => true).catch(() => false)
    if (ok) {
      window.location.reload()
      return
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  restarting.value = false
  toast(t('settings.updates.restartTimeout'), 'error')
}

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast(t('settings.updates.copied'), 'success')
}

async function dismiss() {
  await api('/updates/dismiss', { method: 'POST' })
  await Promise.all([load(), refresh()])
}

onMounted(load)
onBeforeUnmount(() => clearTimeout(poll))
defineExpose({ load })
</script>

<template>
  <section v-if="info" id="updates" class="card max-w-3xl p-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="max-w-xl">
        <h2 class="text-sm font-semibold">{{ t('settings.updates.title') }}</h2>
        <p class="muted mt-1 text-sm">
          {{ t('settings.updates.current', { version: info.current }) }} · {{ t(`settings.updates.modes.${info.install.mode}`, { manager: info.install.manager }) }}
        </p>
      </div>
      <button class="btn" type="button" :disabled="checking || installing" @click="check">
        <Loader2 v-if="checking" class="size-4 animate-spin" /><RefreshCw v-else class="size-4" /> {{ t('settings.updates.check') }}
      </button>
    </div>

    <!-- Version dépréciée : à mettre à jour en priorité -->
    <p v-if="info.deprecated" class="mt-4 flex gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
      <AlertTriangle class="mt-0.5 size-4 shrink-0" /> <span>{{ t('settings.updates.deprecated', { message: info.deprecated }) }}</span>
    </p>

    <div class="mt-4 rounded-lg p-3 text-sm" style="background: var(--surface-2)" aria-live="polite">
      <template v-if="info.available">
        <p class="flex items-center gap-2 font-medium text-brand-700 dark:text-brand-300"><ArrowDownToLine class="size-4" /> {{ t('settings.updates.available', { version: info.latest }) }}</p>
        <p v-if="info.node.ok === false" class="mt-1 flex gap-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle class="size-3.5 shrink-0" /> {{ t('settings.updates.nodeRequired', { required: info.node.required, current: info.node.current }) }}
        </p>
      </template>
      <p v-else-if="info.unpublished" class="muted">{{ t('settings.updates.unpublished') }}</p>
      <p v-else-if="info.checkedAt && !info.error" class="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><Check class="size-4" /> {{ t('settings.updates.upToDate') }}</p>
      <p v-else-if="!info.checkedAt" class="muted">{{ t('settings.updates.neverChecked') }}</p>
      <p v-if="info.error" class="mt-1 text-xs text-amber-700 dark:text-amber-400" dir="auto">{{ info.error === 'offline' ? t('settings.updates.offline') : t('settings.updates.checkFailed', { error: info.error }) }}</p>
      <p v-if="info.checkedAt" class="muted mt-1 text-xs">{{ t('settings.updates.checkedAt', { when: timeAgo(info.checkedAt) }) }}</p>

      <!-- Installer : en un clic dans un workspace, sinon la commande à lancer -->
      <template v-if="info.available && !installing && job.state !== 'done'">
        <div v-if="info.install.canInstall" class="mt-3 flex justify-end">
          <button class="btn btn-primary" type="button" :disabled="info.node.ok === false" @click="confirm = 'update'">
            <ArrowDownToLine class="size-4" /> {{ t('settings.updates.install', { version: info.latest }) }}
          </button>
        </div>
        <div v-else class="mt-3">
          <p class="muted text-xs">{{ t(`settings.updates.howTo.${info.install.mode}`) }}</p>
          <div class="mt-1 flex items-center gap-2">
            <code class="flex-1 overflow-x-auto whitespace-nowrap rounded-md px-2 py-1.5 text-xs" style="background: var(--surface)" dir="ltr">{{ info.command }}</code>
            <button class="btn btn-ghost !p-1.5" type="button" :aria-label="t('settings.updates.copy')" @click="copy(info.command)"><Copy class="size-4" /></button>
          </div>
          <p class="muted mt-1 text-xs">{{ t('settings.updates.thenRestart') }}</p>
        </div>
      </template>
    </div>

    <!-- Installation en cours ou terminée -->
    <div v-if="job.state !== 'idle'" class="mt-4 text-sm" aria-live="polite">
      <p v-if="installing" class="flex items-center gap-2 font-medium"><Loader2 class="size-4 animate-spin" /> {{ t('settings.updates.installing', { version: job.version }) }}</p>
      <template v-else-if="job.state === 'done'">
        <p class="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400"><Check class="size-4" /> {{ t('settings.updates.installed', { version: job.version }) }}</p>
        <div class="mt-2 flex flex-wrap items-center justify-end gap-2">
          <p v-if="!info.install.supervised" class="muted me-auto text-xs">{{ t('settings.updates.restartManually') }}</p>
          <button v-if="info.install.supervised" class="btn btn-primary" type="button" :disabled="restarting" @click="restart">
            <Loader2 v-if="restarting" class="size-4 animate-spin" /><RotateCcw v-else class="size-4" /> {{ restarting ? t('settings.updates.restarting') : t('settings.updates.restart') }}
          </button>
        </div>
      </template>
      <p v-else-if="job.state === 'failed'" class="flex items-center gap-2 font-medium text-red-600 dark:text-red-400"><AlertTriangle class="size-4" /> {{ t('settings.updates.installFailed') }}</p>
      <details class="mt-2" :open="job.state === 'failed'">
        <summary class="muted cursor-pointer text-xs">{{ t('settings.updates.log') }}</summary>
        <pre class="mt-1 max-h-48 overflow-auto rounded-md p-2 text-[11px]" style="background: var(--surface-2)" dir="ltr">{{ job.log }}</pre>
      </details>
    </div>

    <!-- Après une mise à jour : nouveautés, copie de la base, retour possible -->
    <div v-if="info.updatedFrom" class="mt-5 border-t pt-4" style="border-color: var(--border)">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <p class="text-sm font-semibold">{{ t('settings.updates.updatedFrom', { from: info.updatedFrom.from, to: info.updatedFrom.to, when: formatDate(info.updatedFrom.at, false) }) }}</p>
        <button v-if="!info.updatedFrom.seen" class="btn btn-ghost !py-1 text-xs" type="button" @click="dismiss">{{ t('settings.updates.markSeen') }}</button>
      </div>
      <Md v-if="info.updatedFrom.notes" class="mt-2 text-sm" :source="info.updatedFrom.notes" />
      <p v-else class="muted mt-1 text-sm">{{ t('settings.updates.noNotes') }}</p>
      <NuxtLink v-if="info.updatedFrom.guide" :to="{ path: '/docs', query: { guide: info.updatedFrom.guide } }" class="mt-2 inline-block text-xs underline">{{ t('settings.updates.allNotes') }}</NuxtLink>
      <p v-if="info.updatedFrom.backup" class="muted mt-3 text-xs">{{ t('settings.updates.backup') }} <code class="break-all" dir="ltr">{{ info.updatedFrom.backup }}</code></p>
      <div v-if="!installing && job.state !== 'done'" class="mt-3">
        <button v-if="info.install.canInstall" class="btn !py-1 text-xs" type="button" @click="confirm = 'rollback'"><Undo2 class="size-3.5" /> {{ t('settings.updates.rollback', { version: info.updatedFrom.from }) }}</button>
        <p v-else-if="info.rollbackCommand" class="muted text-xs">{{ t('settings.updates.rollbackHint', { version: info.updatedFrom.from }) }} <code dir="ltr">{{ info.rollbackCommand }}</code></p>
      </div>
    </div>

    <label class="mt-5 flex items-start gap-2 text-sm">
      <input type="checkbox" class="mt-0.5" :checked="info.auto" :disabled="info.autoLocked" @change="setAuto(($event.target as HTMLInputElement).checked)">
      <span>
        {{ t('settings.updates.auto') }}
        <span class="muted block text-xs">{{ info.autoLocked ? t('settings.updates.autoLocked') : t('settings.updates.autoHint') }}</span>
      </span>
    </label>

    <Modal :open="Boolean(confirm)" size="md" :title="confirm === 'rollback' ? t('settings.updates.confirmRollbackTitle', { version: target }) : t('settings.updates.confirmTitle', { version: target })" @close="confirm = ''">
      <ul class="list-disc space-y-2 ps-5 text-sm">
        <li>{{ t('settings.updates.confirmInstall', { command: info.install.manager }) }}</li>
        <li>{{ info.install.supervised ? t('settings.updates.confirmRestart') : t('settings.updates.confirmRestartManual') }}</li>
        <li>{{ t('settings.updates.confirmBackup') }}</li>
        <li v-if="confirm === 'rollback'">{{ t('settings.updates.confirmRollback') }}</li>
      </ul>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="confirm = ''">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" type="button" @click="install">{{ confirm === 'rollback' ? t('settings.updates.rollback', { version: target }) : t('settings.updates.install', { version: target }) }}</button>
      </template>
    </Modal>
  </section>
</template>
