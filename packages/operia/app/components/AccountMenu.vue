<script setup lang="ts">
import { LogOut, UserRound } from 'lucide-vue-next'

// Compte connecté (mode équipe) : qui est là, avec quel rôle, et la sortie.
const { signOut } = useApp()
const { me } = usePerson()
const { t } = useI18n()
const route = useRoute()
const open = ref(false)
const root = ref<HTMLElement | null>(null)

const onOutside = (event: MouseEvent) => { if (!root.value?.contains(event.target as Node)) open.value = false }
const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') open.value = false }
watch(() => route.fullPath, () => { open.value = false })
onMounted(() => {
  document.addEventListener('mousedown', onOutside)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onOutside)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div v-if="me.id" ref="root" class="relative">
    <button class="flex size-9 items-center justify-center rounded-full bg-brand-500/15 text-xs font-semibold text-brand-700 transition hover:bg-brand-500/25 dark:text-brand-200" :aria-label="t('team.account.menu', { name: me.name })" :title="me.name" aria-haspopup="menu" :aria-expanded="open" @click="open = !open">{{ initials(me.name) }}</button>
    <div v-if="open" class="card lm-pop absolute end-0 top-full z-40 mt-1 w-60 py-1 shadow-xl" role="menu">
      <div class="px-3 py-2">
        <p class="truncate text-sm font-medium"><bdi>{{ me.name }}</bdi></p>
        <p class="muted truncate text-xs">{{ me.owner ? t('team.owner') : t(`team.roles.${me.role}.name`) }}</p>
      </div>
      <NuxtLink to="/settings?tab=account" role="menuitem" class="row-sep flex items-center gap-2 px-3 py-2 text-sm hover:bg-[var(--surface-2)]"><UserRound class="size-4" /> {{ t('team.account.title') }}</NuxtLink>
      <button role="menuitem" class="flex w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-[var(--surface-2)]" @click="signOut"><LogOut class="size-4 rtl:-scale-x-100" /> {{ t('team.signOut') }}</button>
    </div>
  </div>
</template>
