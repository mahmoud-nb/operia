<script setup lang="ts">
import { Copy, LockKeyhole, RefreshCw } from 'lucide-vue-next'
import { applyLocale } from '~/i18n'

// Navigateur pas encore reconnu : explique comment ouvrir Operia, sans mot de passe à saisir.
// Dès qu'un lien d'ouverture a servi dans un autre onglet, celui-ci reprend tout seul.
const { linkRefused, toasts, toast } = useApp()
const { t } = useI18n()
const command = ref('operia open')

async function check() {
  const session = await $fetch<{ signedIn: boolean, command: string, locale: string }>('/api/session').catch(() => null)
  if (!session) return
  if (session.signedIn) return window.location.reload()
  command.value = session.command
  applyLocale(session.locale)
}
const onVisible = () => { if (!document.hidden) void check() }

async function copy() {
  await navigator.clipboard.writeText(command.value)
  toast(t('actions.copied'), 'success')
}

onMounted(() => {
  // Même thème que le reste de l'interface, dont la mise en page n'est pas encore chargée.
  let stored: string | null = null
  try {
    stored = localStorage.getItem('operia.theme')
  }
  catch { /* stockage indisponible */ }
  document.documentElement.classList.toggle('dark', stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches)
  void check()
  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', check)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center p-4">
    <div class="card w-full max-w-md p-6">
      <LockKeyhole class="size-6 text-brand-500" />
      <h1 class="mt-3 text-lg font-semibold">{{ t('access.title') }}</h1>
      <p v-if="linkRefused" class="mt-2 text-sm text-amber-700 dark:text-amber-400" role="alert">{{ t('access.refused') }}</p>
      <p class="muted mt-2 text-sm leading-relaxed">{{ t('access.why') }}</p>
      <ul class="mt-4 list-disc space-y-3 ps-5 text-sm leading-relaxed">
        <li>{{ t('access.restart') }}</li>
        <li>
          {{ t('access.command') }}
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <code class="rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ command }}</code>
            <button class="btn !py-1 text-xs" @click="copy"><Copy class="size-3.5" /> {{ t('actions.copy') }}</button>
          </div>
        </li>
      </ul>
      <button class="btn mt-5" @click="check"><RefreshCw class="size-4" /> {{ t('access.retry') }}</button>
      <p v-for="item in toasts" :key="item.id" class="muted mt-3 text-xs" role="status">{{ item.text }}</p>
    </div>
  </main>
</template>
