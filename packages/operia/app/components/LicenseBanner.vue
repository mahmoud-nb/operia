<script setup lang="ts">
import { AlertTriangle } from 'lucide-vue-next'

// Ce que la licence change en ce moment, en haut de chaque page : compte en lecture seule,
// business hors licence, puis échéance (rappelée aux administrateurs, qui peuvent agir).
const { license, uncovered } = useLicense()
const { me } = usePerson()
const { t } = useI18n()

const notice = computed(() => {
  if (!license.value) return null
  if (me.value.limited) return { text: t('license.banner.limited'), action: '' }
  if (uncovered.value) return { text: t(license.value.businesses === 1 ? 'license.banner.uncoveredOne' : 'license.banner.uncovered'), action: 'choose' }
  const { state, expiresAt, graceEndsAt } = license.value
  if (!can('admin') || !['expiring', 'grace', 'expired'].includes(state)) return null
  const date = (at: number | null) => formatDay(at === null ? null : new Date(at))
  return { text: t(`license.banner.${state}`, { date: date(expiresAt), end: date(graceEndsAt) }), action: 'renew' }
})
</script>

<template>
  <div v-if="notice" class="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-amber-500/10 px-4 py-2.5 text-sm" role="status">
    <span class="flex gap-2"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" /> <span>{{ notice.text }}</span></span>
    <NuxtLink v-if="notice.action && can('admin')" to="/settings?tab=license" class="font-medium underline">{{ t(`license.banner.${notice.action}`) }}</NuxtLink>
  </div>
</template>
