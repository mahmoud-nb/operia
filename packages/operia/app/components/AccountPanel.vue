<script setup lang="ts">
import { Check, KeyRound, LogOut } from 'lucide-vue-next'
import type { Security } from './TwoFactorCard.vue'

// Mon compte (mode équipe) : nom, mot de passe, double authentification, assistant et
// navigateurs de la personne connectée.
const { api, toast, refresh, signOut } = useApp()
const { me } = usePerson()
const { t } = useI18n()

const name = ref(me.value.name)
const password = ref({ current: '', next: '' })
const busy = ref(false)
const browsers = ref(0)
const security = ref<Security | null>(null)
/** Juste après « operia open », l'ancien mot de passe n'est pas demandé : il est peut-être oublié. */
const trusted = computed(() => Boolean(security.value?.trusted))

const load = async () => { security.value = await api('/me/two-factor') }

async function during(work: () => Promise<void>) {
  busy.value = true
  try {
    await work()
  }
  finally {
    busy.value = false
  }
}

const saveName = () => during(async () => {
  await api('/me', { method: 'PATCH', body: { name: name.value } })
  await refresh()
  name.value = me.value.name
  toast(t('team.account.saved'), 'success')
})

const savePassword = () => during(async () => {
  await api('/me/password', { method: 'POST', body: { current: password.value.current, password: password.value.next } }).catch(async (error) => {
    await load()
    throw error
  })
  password.value = { current: '', next: '' }
  browsers.value++
  toast(t('team.account.passwordChanged'), 'success')
})

onMounted(load)
watch(() => security.value?.active, () => { browsers.value++ })
</script>

<template>
  <div class="max-w-3xl space-y-5">
    <section class="card p-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-sm font-semibold"><bdi>{{ me.name }}</bdi></h2>
          <p class="muted mt-0.5 text-sm"><bdi dir="ltr">{{ me.email }}</bdi> · {{ me.owner ? t('team.owner') : t(`team.roles.${me.role}.name`) }}</p>
          <p class="muted mt-1 text-sm">{{ t(`team.roles.${me.role}.text`) }}</p>
        </div>
        <button class="btn" type="button" @click="signOut"><LogOut class="size-4 rtl:-scale-x-100" /> {{ t('team.signOut') }}</button>
      </div>
      <form class="mt-4 flex flex-wrap items-end gap-2" @submit.prevent="saveName">
        <div class="min-w-0 flex-1 basis-56"><label class="label" for="account-name">{{ t('team.fields.name') }}</label><input id="account-name" v-model="name" class="input" maxlength="80" autocomplete="name" required dir="auto"></div>
        <button class="btn" :disabled="busy || !name.trim() || name.trim() === me.name"><Check class="size-4" /> {{ t('actions.save') }}</button>
      </form>
    </section>

    <section class="card p-5">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><KeyRound class="size-4 text-brand-500" /> {{ t('team.account.password') }}</h2>
      <p class="muted mt-1 text-sm">{{ t('team.account.passwordText') }}<template v-if="trusted">{{ ` ${t('team.second.trusted')}` }}</template></p>
      <form class="mt-3" @submit.prevent="savePassword">
        <input class="hidden" type="email" autocomplete="username" :value="me.email" readonly tabindex="-1" aria-hidden="true">
        <div class="grid gap-3 sm:grid-cols-2">
          <PasswordField v-if="!trusted" id="account-current" v-model="password.current" :label="t('team.account.current')" />
          <PasswordField id="account-next" v-model="password.next" fresh :label="t('team.account.next')" />
        </div>
        <div class="mt-3 flex justify-end"><button class="btn btn-primary" :disabled="busy || !(trusted || password.current) || password.next.length < 12">{{ t('team.account.change') }}</button></div>
      </form>
    </section>

    <TwoFactorCard v-if="security" v-model="security" />
    <McpCommand />
    <AccessPanel :key="browsers" />
  </div>
</template>
