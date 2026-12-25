<script setup lang="ts">
import { MonitorX } from 'lucide-vue-next'

// Navigateurs reconnus sur cette machine, et déconnexion des autres.
const { api, toast } = useApp()
const { confirm } = useConfirm()
const { t } = useI18n()
const access = ref<{ browsers: number } | null>(null)

const load = async () => { access.value = await api('/access') }

async function closeOthers() {
  if (!await confirm({ title: t('access.closeTitle'), text: t('access.closeText'), label: t('access.close'), danger: true })) return
  access.value = await api('/access/close-others', { method: 'POST' })
  toast(t('access.closed'), 'success')
}

onMounted(load)
</script>

<template>
  <section v-if="access" class="card max-w-3xl p-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="max-w-xl">
        <h2 class="text-sm font-semibold">{{ t('access.panelTitle') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('access.browsers', { n: access.browsers }, access.browsers) }} {{ t('access.panelText') }}</p>
      </div>
      <button v-if="access.browsers > 1" class="btn" type="button" @click="closeOthers"><MonitorX class="size-4" /> {{ t('access.close') }}</button>
    </div>
  </section>
</template>
