<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next'

// Enregistrer Operia dans une application d'authentification : à scanner, ou à recopier
// quand Operia est ouvert sur le téléphone lui-même. Le premier code juste termine l'activation.
const props = defineProps<{ setup: { secret: string, qr: { size: number, path: string } } }>()
const code = defineModel<string>({ required: true })
const { t } = useI18n()
const copied = ref(false)
const groups = computed(() => props.setup.secret.match(/.{1,4}/g)?.join(' ') ?? '')

async function copy() {
  await navigator.clipboard.writeText(props.setup.secret)
  copied.value = true
}
</script>

<template>
  <div class="space-y-4">
    <p class="text-sm leading-relaxed">{{ t('team.second.scan') }}</p>
    <!-- Fond blanc dans les deux thèmes : certaines applications ne lisent pas un code inversé. -->
    <svg role="img" :aria-label="t('team.second.qr')" class="mx-auto size-48 rounded-lg bg-white" :viewBox="`0 0 ${setup.qr.size} ${setup.qr.size}`" shape-rendering="crispEdges"><path :d="setup.qr.path" fill="#000" /></svg>
    <div>
      <p class="muted text-xs">{{ t('team.second.manual') }}</p>
      <div class="mt-1 flex flex-wrap items-center gap-2">
        <code class="min-w-0 break-words rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ groups }}</code>
        <button type="button" class="btn !py-1 text-xs" @click="copy"><component :is="copied ? Check : Copy" class="size-3.5" /> {{ t(copied ? 'team.second.copied' : 'actions.copy') }}</button>
      </div>
    </div>
    <div>
      <CodeField id="setup-code" v-model="code" />
      <p class="muted mt-1 text-xs">{{ t('team.second.clock') }}</p>
    </div>
  </div>
</template>
