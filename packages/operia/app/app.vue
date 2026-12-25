<script setup lang="ts">
const { locked } = useApp()
</script>

<template>
  <LockedScreen v-if="locked" />
  <NuxtLayout v-else>
    <NuxtPage />
  </NuxtLayout>
</template>
