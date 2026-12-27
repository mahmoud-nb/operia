<script setup lang="ts">
// Code du téléphone (six chiffres) ou, si `recovery`, code de secours à la place.
const props = defineProps<{ id: string, recovery?: boolean }>()
const value = defineModel<string>({ required: true })
const { t } = useI18n()
const rescue = ref(false)

function swap() {
  rescue.value = !rescue.value
  value.value = ''
  void nextTick(() => document.getElementById(props.id)?.focus())
}
</script>

<template>
  <div>
    <label class="label" :for="id">{{ t(rescue ? 'team.second.recoveryCode' : 'team.second.code') }}</label>
    <input v-if="rescue" :id="id" v-model="value" class="input font-mono" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20" placeholder="xxxxx-xxxxx" required dir="ltr">
    <input v-else :id="id" v-model="value" class="input font-mono tracking-[0.3em]" inputmode="numeric" autocomplete="one-time-code" maxlength="9" placeholder="000000" required dir="ltr">
    <button v-if="recovery" type="button" class="mt-1 text-xs underline" @click="swap">{{ t(rescue ? 'team.second.useApp' : 'team.second.useRecovery') }}</button>
  </div>
</template>
