<script setup lang="ts">
import { ShieldCheck } from 'lucide-vue-next'

// Double authentification de la personne connectée : activer, changer de téléphone, refaire
// ses codes de secours, désactiver. Chaque action redemande le mot de passe, et le code si
// elle est active, sauf juste après « operia open » (`trusted`).
export interface Security { active: boolean, since: number, left: number, required: boolean, trusted: boolean }
type Action = 'enable' | 'change' | 'renew' | 'disable'

const security = defineModel<Security>({ required: true })
const { api, toast } = useApp()
const { t } = useI18n()
const { me } = usePerson()

const action = ref<Action | null>(null)
const proof = ref({ password: '', code: '' })
const setup = ref<{ ticket: string, secret: string, qr: { size: number, path: string } } | null>(null)
const code = ref('')
const recovery = ref<string[]>([])
const busy = ref(false)

const title = computed(() => (recovery.value.length ? t('team.second.codesTitle') : action.value ? t(`team.second.titles.${action.value}`) : ''))
const ready = computed(() => (setup.value ? code.value.trim().length >= 6 : proof.value.password && (!security.value.active || proof.value.code.trim().length >= 6)))

function close() {
  action.value = null
  setup.value = null
  recovery.value = []
  proof.value = { password: '', code: '' }
  code.value = ''
}

async function during(work: () => Promise<void>) {
  busy.value = true
  try {
    await work()
  }
  catch (error) {
    // Les quinze minutes qui suivent « operia open » sont peut-être passées : le mot de passe redevient nécessaire.
    security.value = await api('/me/two-factor')
    throw error
  }
  finally {
    busy.value = false
  }
}

function receive({ recovery: codes, ...view }: Security & { recovery?: string[] }) {
  security.value = view
  recovery.value = codes ?? []
}

const send = () => during(async () => {
  if (setup.value) {
    receive(await api('/me/two-factor', { method: 'POST', body: { ticket: setup.value.ticket, code: code.value } }))
    toast(t(action.value === 'change' ? 'team.second.changed' : 'team.second.enabled'), 'success')
    setup.value = null
  }
  else if (action.value === 'renew') {
    receive(await api('/me/two-factor/recovery', { method: 'POST', body: proof.value }))
  }
  else if (action.value === 'disable') {
    receive(await api('/me/two-factor/disable', { method: 'POST', body: proof.value }))
    close()
    toast(t('team.second.disabled'), 'success')
  }
  else {
    setup.value = await api('/me/two-factor/setup', { method: 'POST', body: proof.value })
    void nextTick(() => document.getElementById('setup-code')?.focus({ preventScroll: true }))
  }
})

/** Sans rien à prouver, on passe directement à l'étape utile ; désactiver demande toujours une confirmation. */
async function open(next: Action) {
  action.value = next
  if (security.value.trusted && next !== 'disable') await send().catch(close)
}
</script>

<template>
  <section class="card p-5">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><ShieldCheck class="size-4 text-brand-500" /> {{ t('team.second.title') }}</h2>
      <StatusBadge :label="security.active ? t('team.second.on', { date: formatDay(new Date(security.since)) }) : t('team.second.off')" :tone="security.active ? 'green' : 'gray'" />
    </div>
    <p class="muted mt-1 text-sm">{{ t('team.second.text') }}</p>
    <template v-if="security.active">
      <p class="mt-2 text-sm" :class="security.left < 4 ? 'text-amber-700 dark:text-amber-400' : 'muted'">{{ t('team.second.left', { n: security.left }, security.left) }}<template v-if="security.left < 4">{{ ` ${t('team.second.few')}` }}</template></p>
      <p v-if="security.required" class="muted mt-1 text-sm">{{ t('team.second.requiredNote') }}</p>
    </template>
    <div class="mt-3 flex flex-wrap justify-end gap-2">
      <button v-if="!security.active" type="button" class="btn btn-primary" @click="open('enable')">{{ t('team.second.enable') }}</button>
      <template v-else>
        <button v-if="!security.required" type="button" class="btn btn-ghost" @click="open('disable')">{{ t('team.second.disable') }}</button>
        <button type="button" class="btn" @click="open('renew')">{{ t('team.second.renew') }}</button>
        <button type="button" class="btn" @click="open('change')">{{ t('team.second.change') }}</button>
      </template>
    </div>

    <Modal :open="Boolean(action)" size="sm" :title="title" @close="close">
      <RecoveryCodes v-if="recovery.length" :codes="recovery" />
      <form v-else-if="action" id="second-form" class="space-y-4" @submit.prevent="send">
        <AuthenticatorSetup v-if="setup" v-model="code" :setup="setup" />
        <template v-else>
          <p class="text-sm">{{ t(security.trusted ? 'team.second.trusted' : action === 'disable' ? 'team.second.disableText' : action === 'change' ? 'team.second.changeText' : 'team.second.proof') }}</p>
          <template v-if="!security.trusted">
            <input class="hidden" type="email" autocomplete="username" :value="me.email" readonly tabindex="-1" aria-hidden="true">
            <PasswordField id="second-password" v-model="proof.password" :label="t('team.account.current')" />
            <CodeField v-if="security.active" id="second-code" v-model="proof.code" recovery />
          </template>
        </template>
      </form>
      <template #footer>
        <button v-if="recovery.length" class="btn btn-primary" @click="close">{{ t('team.second.saved') }}</button>
        <template v-else>
          <button class="btn" @click="close">{{ t('actions.cancel') }}</button>
          <button class="btn btn-primary" form="second-form" :disabled="busy || !(ready || (security.trusted && !setup))">{{ t(setup ? 'team.second.verify' : action === 'disable' ? 'team.second.disable' : 'team.second.continue') }}</button>
        </template>
      </template>
    </Modal>
  </section>
</template>
