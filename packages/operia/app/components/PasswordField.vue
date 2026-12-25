<script setup lang="ts">
import { Eye, EyeOff } from 'lucide-vue-next'

// Mot de passe : affichable plutôt que demandé deux fois.
const props = defineProps<{ id: string, label: string, fresh?: boolean }>()
const value = defineModel<string>({ required: true })
const shown = ref(false)
const { t } = useI18n()
const autocomplete = computed(() => (props.fresh ? 'new-password' : 'current-password'))
</script>

<template>
  <div>
    <label class="label" :for="id">{{ label }}</label>
    <div class="relative" dir="ltr">
      <input :id="id" v-model="value" class="input !pe-10" :type="shown ? 'text' : 'password'" :autocomplete="autocomplete" :minlength="fresh ? 12 : undefined" maxlength="200" required :aria-describedby="fresh ? `${id}-hint` : undefined">
      <button type="button" class="muted absolute inset-y-0 end-0 flex w-10 items-center justify-center" :aria-label="t(shown ? 'team.hidePassword' : 'team.showPassword')" :title="t(shown ? 'team.hidePassword' : 'team.showPassword')" @click="shown = !shown"><component :is="shown ? EyeOff : Eye" class="size-4" /></button>
    </div>
    <p v-if="fresh" :id="`${id}-hint`" class="muted mt-1 text-xs">{{ t('team.passwordHint') }}</p>
  </div>
</template>
