<script setup lang="ts">
import { KeyRound } from 'lucide-vue-next'

// Explique pourquoi une fonction manque, dans quelle offre elle se trouve et ce qui reste
// possible sans elle. N'affiche rien quand la licence la contient.
const props = defineProps<{ feature: LicenseFeature }>()
const { licensed } = useLicense()
const { t } = useI18n()
const plan = computed(() => LICENSE_FEATURES[props.feature])
</script>

<template>
  <div v-if="!licensed(feature)" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-4 py-3 text-sm" style="background: var(--surface-2)" role="note">
    <KeyRound class="size-4 shrink-0 text-brand-500" />
    <div class="min-w-0 flex-1 basis-60">
      <p class="font-medium">{{ t(`license.features.${feature}`) }}</p>
      <p class="muted text-xs">{{ t(`license.notice.${plan}`) }} {{ t(`license.hints.${feature}`) }}</p>
    </div>
    <NuxtLink v-if="can('admin')" to="/settings?tab=license" class="btn !py-1 text-xs">{{ t('license.open') }}</NuxtLink>
    <p v-else class="muted text-xs">{{ t('license.notice.askAdmin') }}</p>
  </div>
</template>
