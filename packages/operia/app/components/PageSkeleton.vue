<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next'

// Page en cours de chargement : sa forme apparaît tout de suite (après un court délai, pour
// ne pas clignoter), et une reprise est proposée si la réponse tarde ou n'arrive pas.
const { t } = useI18n()
const slow = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => (timer = setTimeout(() => (slow.value = true), 8000)))
onBeforeUnmount(() => clearTimeout(timer))
const reload = () => location.reload()
</script>

<template>
  <div class="page-skeleton" role="status" aria-live="polite">
    <span class="sr-only">{{ t('loading.label') }}</span>
    <div aria-hidden="true">
      <div class="lm-skeleton h-7 w-56 max-w-full rounded-lg" />
      <div class="lm-skeleton mt-3 h-4 w-96 max-w-full rounded" />
      <div class="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div v-for="n in 4" :key="n" class="lm-skeleton h-24 rounded-xl" />
      </div>
      <div class="mt-5 grid gap-5 xl:grid-cols-3">
        <div class="lm-skeleton h-64 rounded-xl xl:col-span-2" />
        <div class="lm-skeleton h-64 rounded-xl" />
      </div>
    </div>
    <div v-if="slow" class="card mt-5 flex flex-wrap items-center gap-3 p-4 text-sm">
      <span class="min-w-0 flex-1">{{ t('loading.slow') }}</span>
      <button class="btn" @click="reload"><RefreshCw class="size-4" /> {{ t('loading.retry') }}</button>
    </div>
  </div>
</template>
