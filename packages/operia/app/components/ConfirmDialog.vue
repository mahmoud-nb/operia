<script setup lang="ts">
// Fenêtre de confirmation unique, alimentée par useConfirm().
const { request, settle } = useConfirm()
const { t } = useI18n()
</script>

<template>
  <Modal :open="Boolean(request)" size="sm" :title="request?.title" @close="settle(false)">
    <p v-if="request?.text" class="text-sm leading-relaxed" dir="auto">{{ request.text }}</p>
    <template #footer>
      <button class="btn" @click="settle(false)">{{ t('actions.cancel') }}</button>
      <button class="btn" :class="request?.danger ? 'btn-danger' : 'btn-primary'" data-autofocus @click="settle(true)">{{ request?.label }}</button>
    </template>
  </Modal>
</template>
