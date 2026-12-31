<script setup lang="ts">
import { Plug, RefreshCw, Zap } from 'lucide-vue-next'

// Lecture automatique des résultats par les connecteurs : sources, dernière lecture,
// activation, lecture à la demande. Affichée au-dessus des résultats à mesurer.
const emit = defineEmits<{ collected: [] }>()
const { api, currentId, toast } = useApp()
const { licensed } = useLicense()
const { t } = useI18n()

const status = ref<any>(null)
const reading = ref(false)

async function load() {
  if (!currentId.value) return
  status.value = await api('/results/collect')
}

async function toggle() {
  status.value = await api('/results/collect', { method: 'PUT', body: { enabled: !status.value.enabled } })
}

async function readNow() {
  reading.value = true
  try {
    const report = await api('/results/collect', { method: 'POST' })
    if (report.status === 'nothing') toast(t('collect.nothing'), 'info')
    else if (report.status === 'busy') toast(t('collect.busy'), 'info')
    else if (report.status === 'failed') toast(t('collect.failed', { error: report.error ?? '' }), 'error')
    else toast(t('collect.report', { recorded: report.recorded, missed: report.missed }), report.recorded ? 'success' : 'info')
    await load()
    emit('collected')
  }
  finally {
    reading.value = false
  }
}

onMounted(load)
watch(currentId, load)
useLive(['results.collected', 'connector.'], load, 800)
</script>

<template>
  <LicenseNotice v-if="!licensed('results')" feature="results" class="mb-4" />
  <div v-else-if="status" class="card mb-4 p-4">
    <!-- Aucun connecteur capable de lire les résultats -->
    <div v-if="!status.sources.length" class="flex flex-wrap items-center gap-3">
      <Plug class="size-5 shrink-0 text-brand-500" />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium">{{ t('collect.noSourceTitle') }}</p>
        <p class="muted text-xs">{{ t('collect.noSourceText') }}</p>
      </div>
      <NuxtLink v-if="can('admin')" to="/connectors" class="btn !py-1 text-xs">{{ t('collect.openConnectors') }}</NuxtLink>
    </div>

    <div v-else class="flex flex-wrap items-center gap-3">
      <Zap class="size-5 shrink-0" :class="status.auto ? 'text-emerald-500' : 'text-slate-400'" />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium">
          {{ status.auto ? t('collect.autoOn') : status.enabled ? t('collect.autoWaiting') : t('collect.autoOff') }}
          <span class="muted font-normal">· {{ status.sources.map((s: any) => s.name).join(', ') }}</span>
        </p>
        <p class="muted text-xs">
          <template v-if="status.last">{{ t('collect.last', { when: timeAgo(status.last.at), recorded: status.last.recorded ?? 0, missed: status.last.missed ?? 0 }) }}</template>
          <template v-else>{{ t('collect.never') }}</template>
          <template v-if="status.enabled && status.simulation"> · {{ t('collect.simulation') }}</template>
          <template v-if="status.exhausted"> · <span class="text-amber-600">{{ t('collect.exhausted', { n: status.exhausted }) }}</span></template>
        </p>
      </div>
      <label class="flex items-center gap-2 text-xs"><input :disabled="!can('admin')" type="checkbox" :checked="status.enabled" @change="toggle"> {{ t('collect.enabled') }}</label>
      <button v-if="can('contributor')" class="btn !py-1 text-xs" :disabled="reading" @click="readNow">
        <RefreshCw class="size-3.5" :class="reading ? 'animate-spin' : ''" /> {{ reading ? t('collect.reading') : t('collect.readNow') }}
      </button>
    </div>
  </div>
</template>
