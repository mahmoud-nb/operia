<script setup lang="ts">
import { Copy, KeyRound, Plug } from 'lucide-vue-next'

// Commande qui relie un assistant (Claude Code) à Operia. À l'écran, le jeton reste masqué.
// En équipe, le jeton est personnel : l'assistant a les business et les droits de son titulaire.
const { api, toast } = useApp()
const { me } = usePerson()
const { confirm } = useConfirm()
const { t } = useI18n()
const token = ref('')
const command = (value: string) => `claude mcp add --transport http operia ${window.location.origin}/mcp --header "Authorization: Bearer ${value}"`

async function copy() {
  await navigator.clipboard.writeText(command(token.value))
  toast(t('actions.copied'), 'success')
}

async function renew() {
  if (!await confirm({ title: t('connectors.newTokenTitle'), text: t('connectors.newTokenText'), label: t('connectors.newToken'), danger: true })) return
  token.value = (await api('/access/mcp-token', { method: 'POST' })).mcpToken
  toast(t('connectors.newTokenDone'), 'success')
}

onMounted(async () => { token.value = (await api('/access')).mcpToken })
</script>

<template>
  <section class="card p-4">
    <h2 class="flex items-center gap-2 text-sm font-semibold"><Plug class="size-4 text-brand-500" /> {{ t('connectors.claudeTitle') }}</h2>
    <p class="muted mt-1 text-sm">{{ t('connectors.claudeText') }}</p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <code class="min-w-0 break-all rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ command(`${token.slice(0, 11)}…`) }}</code>
      <button class="btn !py-1 text-xs" @click="copy"><Copy class="size-3.5" /> {{ t('actions.copy') }}</button>
      <button class="btn !py-1 text-xs" @click="renew"><KeyRound class="size-3.5" /> {{ t('connectors.newToken') }}</button>
    </div>
    <p class="muted mt-2 text-xs">{{ t('connectors.claudeToken') }}</p>
    <p class="muted mt-1 text-xs">{{ t(can('contributor') ? 'connectors.claudeTools' : 'team.mcpReadOnly') }}</p>
    <p v-if="me.id" class="muted mt-1 text-xs">{{ t('team.mcpPersonal') }}</p>
  </section>
</template>
