<script setup lang="ts">
import { Check, Link2 } from 'lucide-vue-next'

// Adresse publique des liens de relecture : elle n'ouvre que la page vue par les clients.
const { api, toast } = useApp()
const { t } = useI18n()
const saved = ref<{ address: string, used: string } | null>(null)
const address = ref('')
const busy = ref(false)

function show(value: { address: string, used: string }) {
  saved.value = value
  address.value = value.address
}
async function save() {
  busy.value = true
  try {
    show(await api('/review-address', { method: 'PUT', body: { address: address.value } }))
    toast(t('team.address.saved'), 'success')
  }
  finally {
    busy.value = false
  }
}
onMounted(async () => show(await api('/review-address')))
useLive(['team.address'], async () => show(await api('/review-address')))
</script>

<template>
  <section v-if="saved" class="card p-5">
    <h2 class="flex items-center gap-2 text-sm font-semibold"><Link2 class="size-4 text-brand-500" /> {{ t('team.clients.title') }}</h2>
    <p class="muted mt-1 text-sm">{{ t('team.clients.text') }} <NuxtLink to="/docs?guide=08-relecture" class="underline">{{ t('team.address.guide') }}</NuxtLink></p>
    <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="save">
      <div class="min-w-0 flex-1 basis-64"><label class="label" for="client-address">{{ t('team.address.label') }}</label><input id="client-address" v-model="address" class="input" inputmode="url" dir="ltr" placeholder="https://review.example.com"></div>
      <button class="btn" :disabled="busy || address.trim() === saved.address"><Check class="size-4" /> {{ t('actions.save') }}</button>
    </form>
    <p class="muted mt-2 text-xs">{{ t(saved.address ? 'team.clients.set' : saved.used ? 'team.clients.shared' : 'team.clients.none') }}</p>
  </section>
</template>
