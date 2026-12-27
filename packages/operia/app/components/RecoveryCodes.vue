<script setup lang="ts">
import { Check, Copy, Download } from 'lucide-vue-next'

// Codes de secours : montrés une seule fois, il n'en reste ensuite que des empreintes.
const props = defineProps<{ codes: string[] }>()
const { t } = useI18n()
const copied = ref(false)

async function copy() {
  await navigator.clipboard.writeText(props.codes.join('\n'))
  copied.value = true
}

function download() {
  const url = URL.createObjectURL(new Blob([`${t('team.second.codesTitle')} · Operia · ${window.location.host}\n\n${props.codes.join('\n')}\n`], { type: 'text/plain;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: 'operia-codes.txt' }).click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm leading-relaxed">{{ t('team.second.codesText') }}</p>
    <ul class="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg p-4 text-center font-mono text-sm" dir="ltr" style="background: var(--surface-2)">
      <li v-for="code in codes" :key="code">{{ code }}</li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn !py-1 text-xs" @click="copy"><component :is="copied ? Check : Copy" class="size-3.5" /> {{ t(copied ? 'team.second.copied' : 'actions.copy') }}</button>
      <button type="button" class="btn !py-1 text-xs" @click="download"><Download class="size-3.5" /> {{ t('team.second.download') }}</button>
    </div>
  </div>
</template>
