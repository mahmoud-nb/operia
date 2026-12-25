<script setup lang="ts">
import { ExternalLink, Landmark, Pencil, RefreshCw } from 'lucide-vue-next'

// Crédit restant chez chaque fournisseur d'IA : lu avec la clé, ou saisi puis décompté.
const { api, toast } = useApp()
const { t } = useI18n()

const items = ref<any[]>([])
const editing = ref<{ item: any, amount: string } | null>(null)
const busy = ref(false)

const TONES: Record<string, { badge: Tone, text: string }> = {
  ok: { badge: 'green', text: '' },
  low: { badge: 'amber', text: 'text-amber-600 dark:text-amber-400' },
  empty: { badge: 'red', text: 'text-red-600 dark:text-red-400' },
  unknown: { badge: 'gray', text: 'muted' },
}
const amountOf = (item: any) => item.amounts.map((a: any) => formatMoney(a.amount, a.currency)).join(' + ')

/** D'où vient le chiffre, et ce qu'il vaut. */
function origin(item: any): string {
  if (item.source === 'api') return t(item.keyLimit ? 'balances.keyLimit' : 'balances.read', { when: timeAgo(item.at) })
  if (item.source === 'manual') return t('balances.estimated', { amount: formatCost(item.entered), date: formatDay(item.at) })
  return t('balances.unavailable')
}

async function load(fresh = false) {
  items.value = (await api(`/providers/balances${fresh ? '?fresh=1' : ''}`)).items
}

async function refresh() {
  busy.value = true
  try {
    await load(true)
  }
  finally {
    busy.value = false
  }
}

async function save() {
  if (!editing.value) return
  busy.value = true
  try {
    items.value = (await api(`/providers/${editing.value.item.id}/balance`, { method: 'PUT', body: { amount: editing.value.amount } })).items
    editing.value = null
    toast(t('balances.saved'), 'success')
  }
  finally {
    busy.value = false
  }
}

onMounted(() => load())
useLive(['run.finished', 'provider.'], () => load(), 3000)
</script>

<template>
  <section v-if="items.length" class="card">
    <div class="flex flex-wrap items-start justify-between gap-2 px-5 pt-4 pb-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-sm font-semibold"><Landmark class="size-4 text-brand-500" /> {{ t('balances.title') }}</h2>
        <p class="muted mt-1 max-w-2xl text-xs">{{ t('balances.hint') }}</p>
      </div>
      <button class="btn !py-1 text-xs" :disabled="busy" @click="refresh"><RefreshCw class="size-3.5" :class="busy ? 'animate-spin' : ''" /> {{ t('balances.refresh') }}</button>
    </div>
    <div v-for="item in items" :key="item.id" class="row-sep flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
      <div class="min-w-0 flex-1 basis-56">
        <p class="flex flex-wrap items-center gap-2 text-sm font-medium">{{ item.name }} <StatusBadge v-if="item.state === 'low' || item.state === 'empty'" :label="t(`balances.states.${item.state}`)" :tone="TONES[item.state]!.badge" /></p>
        <p class="muted text-xs">{{ origin(item) }}<template v-if="item.spent7 > 0"> · {{ t('balances.week', { amount: formatCost(item.spent7) }) }}</template></p>
        <p v-if="item.error" class="text-xs text-red-600 dark:text-red-400">{{ item.error }}</p>
      </div>
      <p class="text-lg font-semibold whitespace-nowrap" :class="TONES[item.state]!.text">{{ item.amounts.length ? `${item.source === 'manual' ? '≈ ' : ''}${amountOf(item)}` : '—' }}</p>
      <div class="flex items-center gap-1">
        <button v-if="item.source !== 'api'" class="btn !py-1 text-xs" @click="editing = { item, amount: '' }"><Pencil class="size-3.5" /> {{ t(item.source === 'manual' ? 'balances.update' : 'balances.enter') }}</button>
        <a v-if="item.billingUrl" :href="item.billingUrl" target="_blank" rel="noopener noreferrer" class="btn btn-ghost !py-1 text-xs"><ExternalLink class="size-3.5" /> {{ t('balances.open') }}</a>
      </div>
    </div>

    <Modal :open="Boolean(editing)" size="sm" :title="t('balances.modalTitle', { name: editing?.item.name ?? '' })" @close="editing = null">
      <form v-if="editing" id="balance-form" @submit.prevent="save">
        <label class="label" for="balance-amount">{{ t('balances.field') }}</label>
        <div class="flex items-center gap-2" dir="ltr"><span class="muted text-sm">$</span><input id="balance-amount" v-model="editing.amount" class="input" inputmode="decimal" placeholder="10"></div>
        <p class="muted mt-1 text-xs">{{ t('balances.fieldHint') }}</p>
      </form>
      <template #footer>
        <button class="btn" @click="editing = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" type="submit" form="balance-form" :disabled="busy">{{ t('actions.save') }}</button>
      </template>
    </Modal>
  </section>
</template>
