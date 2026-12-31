<script setup lang="ts">
import { AlertTriangle, Check, FileUp, KeyRound, Lock, Trash2 } from 'lucide-vue-next'
import { intlLocale } from '~/i18n'

// Licence : ce qu'elle couvre, son échéance, et son installation (jeton collé ou fichier
// .lic). Elle est vérifiée sur cet ordinateur, sans appel à l'extérieur.
const { api, refresh, toast } = useApp()
const { confirm } = useConfirm()
const { t } = useI18n()

interface Details { id: string, licensee: { name: string, country?: string }, plan: string, startsAt: number, expiresAt: number, graceEndsAt: number, supportEndsAt: number }
interface View {
  state: LicenseSummary['state']
  reason: string
  env: boolean
  license: Details | null
  next: Details | null
  enforced: boolean
  free: '' | 'simulation' | 'source'
  limits: { businesses: number | null, users: number | null }
  accounts: number
  used: number
  features: { id: LicenseFeature, plan: 'pro' | 'agency', included: boolean }[]
  items: { id: string, name: string, demo: boolean, covered: boolean }[]
}

const view = ref<View | null>(null)
const token = ref('')
const installing = ref(false)
const chosen = ref<string[]>([])
const busy = ref(false)
const file = ref<HTMLInputElement | null>(null)

const TONES = { none: 'gray', invalid: 'red', pending: 'blue', valid: 'green', expiring: 'amber', grace: 'amber', expired: 'red' } as const
const PLANS = ['pro', 'agency', 'trial']
const planName = (plan: string) => (PLANS.includes(plan) ? t(`license.plans.${plan}`) : plan)
const day = (at: number) => new Date(at).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
const usage = (n: number, max: number | null) => (max === null ? t('license.unlimited', { n }) : t('license.usage', { n, max }))
/** La licence ne couvre pas tous les business : à la personne de choisir lesquels. */
const choosing = computed(() => view.value?.limits.businesses != null && view.value.items.some(item => !item.covered))
const showForm = computed(() => !view.value?.env && (installing.value || !view.value?.license))
const note = computed(() => {
  const current = view.value?.license
  const state = view.value?.state ?? 'none'
  if (!current || !['expiring', 'grace', 'expired', 'pending'].includes(state) || (state === 'expiring' && view.value?.next)) return ''
  return t(`license.notes.${state}`, { date: day(state === 'pending' ? current.startsAt : current.expiresAt), end: day(current.graceEndsAt) })
})

function show(value: View) {
  view.value = value
  chosen.value = value.items.filter(item => item.covered).map(item => item.id)
}
const load = async () => show(await api('/license'))

async function during(work: () => Promise<void>) {
  busy.value = true
  try {
    await work()
    // Menus, rappels et fonctions suivent aussitôt.
    await refresh()
  }
  catch { /* message déjà affiché */ }
  finally {
    busy.value = false
  }
}

const install = () => during(async () => {
  show(await api('/license', { method: 'PUT', body: { token: token.value } }))
  token.value = ''
  installing.value = false
  toast(t('license.installed'), 'success')
})

async function choose(event: Event) {
  const input = event.target as HTMLInputElement
  token.value = (await input.files?.[0]?.text())?.trim() ?? ''
  input.value = ''
}

async function remove() {
  if (!await confirm({ title: t('license.removeTitle'), text: t('license.removeText'), label: t('license.remove'), danger: true })) return
  await during(async () => {
    show(await api('/license', { method: 'DELETE' }))
    toast(t('license.removed'), 'success')
  })
}

const saveChoice = () => during(async () => {
  show(await api('/license/businesses', { method: 'PUT', body: { ids: chosen.value } }))
  toast(t('license.coverSaved'), 'success')
})

onMounted(load)
</script>

<template>
  <div v-if="view" class="max-w-3xl space-y-5">
    <section class="card p-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <h2 class="flex flex-wrap items-center gap-2 text-sm font-semibold"><KeyRound class="size-4 text-brand-500" /> {{ t('license.title') }} <StatusBadge :label="t(`license.states.${view.state}`)" :tone="TONES[view.state]" /></h2>
        <div v-if="view.license && !view.env" class="flex flex-wrap gap-2">
          <button v-if="!installing" class="btn" type="button" @click="installing = true">{{ t('license.replace') }}</button>
          <button class="btn btn-ghost btn-icon" type="button" :disabled="busy" :aria-label="t('license.remove')" :title="t('license.remove')" @click="remove"><Trash2 class="size-4" /></button>
        </div>
      </div>
      <p class="muted mt-1 text-sm">{{ t('license.text') }} <NuxtLink to="/docs?guide=09-licence" class="underline">{{ t('license.guide') }}</NuxtLink></p>

      <p v-if="view.reason" class="mt-4 flex gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"><AlertTriangle class="mt-0.5 size-4 shrink-0" /> <span>{{ view.reason }}</span></p>
      <p v-if="note" class="mt-4 flex gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" /> <span>{{ note }}</span></p>
      <p v-if="view.next" class="mt-4 flex gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm"><Check class="mt-0.5 size-4 shrink-0 text-emerald-600" /> <span>{{ t('license.notes.next', { id: view.next.id, date: day(view.next.startsAt) }) }}</span></p>
      <p v-if="view.free" class="mt-4 rounded-lg px-3 py-2 text-sm" style="background: var(--surface-2)">{{ t(`license.notes.${view.free}`) }}</p>

      <dl class="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <template v-if="view.license">
          <div><dt class="muted text-xs">{{ t('license.fields.licensee') }}</dt><dd class="font-medium"><bdi>{{ view.license.licensee.name }}</bdi></dd></div>
          <div><dt class="muted text-xs">{{ t('license.fields.plan') }}</dt><dd class="font-medium">{{ planName(view.license.plan) }}</dd></div>
          <div><dt class="muted text-xs">{{ t('license.fields.period') }}</dt><dd>{{ t('license.range', { from: day(view.license.startsAt), to: day(view.license.expiresAt) }) }}</dd></div>
          <div><dt class="muted text-xs">{{ t('license.fields.support') }}</dt><dd>{{ day(view.license.supportEndsAt) }}</dd></div>
          <div><dt class="muted text-xs">{{ t('license.fields.id') }}</dt><dd><bdi dir="ltr">{{ view.license.id }}</bdi></dd></div>
        </template>
        <div class="sm:col-start-1"><dt class="muted text-xs">{{ t('license.fields.businesses') }}</dt><dd>{{ usage(view.used, view.limits.businesses) }}<span v-if="view.items.some(item => item.demo)" class="muted block text-xs">{{ t('license.demoFree') }}</span></dd></div>
        <div><dt class="muted text-xs">{{ t('license.fields.accounts') }}</dt><dd>{{ usage(Math.max(1, view.accounts), view.limits.users) }}</dd></div>
      </dl>
      <p v-if="view.env" class="muted mt-4 text-xs">{{ t('license.notes.env') }}</p>

      <!-- Installation : le contenu du fichier, collé ou lu -->
      <form v-if="showForm" class="mt-5 border-t pt-4" style="border-color: var(--border)" @submit.prevent="install">
        <h3 class="text-sm font-medium">{{ t(view.license ? 'license.replace' : 'license.install') }}</h3>
        <label class="label mt-3" for="license-token">{{ t('license.paste') }}</label>
        <textarea id="license-token" v-model="token" class="input font-mono text-xs" rows="4" dir="ltr" spellcheck="false" autocomplete="off" aria-describedby="license-hint" />
        <p id="license-hint" class="muted mt-1 text-xs">{{ t('license.pasteHint') }}</p>
        <input ref="file" type="file" class="hidden" accept=".lic,.txt,text/plain" :aria-label="t('license.chooseFile')" @change="choose">
        <div class="mt-3 flex flex-wrap justify-end gap-2">
          <button v-if="view.license" class="btn btn-ghost" type="button" @click="installing = false">{{ t('actions.cancel') }}</button>
          <button class="btn" type="button" @click="file?.click()"><FileUp class="size-4" /> {{ t('license.chooseFile') }}</button>
          <button class="btn btn-primary" :disabled="busy || !token.trim()">{{ t('license.submit') }}</button>
        </div>
      </form>
    </section>

    <!-- Plus de business que n'en couvre la licence -->
    <section v-if="choosing" class="card p-5">
      <h2 class="text-sm font-semibold">{{ t('license.coverTitle') }}</h2>
      <p class="muted mt-1 text-sm">{{ view.limits.businesses === 1 ? t('license.coverTextOne') : t('license.coverText', { max: view.limits.businesses }) }}</p>
      <ul class="mt-3">
        <li v-for="item in view.items" :key="item.id">
          <label class="flex min-h-9 items-center gap-2 text-sm">
            <input v-if="view.limits.businesses === 1" type="radio" name="license-business" :checked="chosen.includes(item.id)" @change="chosen = [item.id]">
            <input v-else v-model="chosen" type="checkbox" :value="item.id" :disabled="!chosen.includes(item.id) && chosen.length >= view.limits.businesses!">
            <bdi class="truncate">{{ item.name }}</bdi>
            <span v-if="item.demo" class="badge">{{ t('license.demo') }}</span>
            <StatusBadge v-if="item.covered" :label="t('license.covered')" tone="green" />
          </label>
        </li>
      </ul>
      <div class="mt-3 flex justify-end"><button class="btn btn-primary" type="button" :disabled="busy" @click="saveChoice">{{ t('license.coverSave') }}</button></div>
    </section>

    <section class="card">
      <h2 class="px-5 py-4 text-sm font-semibold">{{ t('license.featuresTitle') }}</h2>
      <ul>
        <li v-for="feature in view.features" :key="feature.id" class="row-sep flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
          <component :is="feature.included ? Check : Lock" class="size-4 shrink-0" :class="feature.included ? 'text-emerald-600' : 'text-slate-400'" role="img" :aria-label="t(feature.included ? 'license.included' : 'license.locked')" />
          <span class="min-w-0 flex-1 basis-60">{{ t(`license.features.${feature.id}`) }}</span>
          <span class="badge">{{ t(`license.fromPlan.${feature.plan}`) }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
