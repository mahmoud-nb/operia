<script setup lang="ts">
import { Check, Copy, Globe, KeyRound, Pencil, ShieldCheck, ShieldOff, Trash2, UserPlus, Users } from 'lucide-vue-next'

// Équipe : passer du mode solo (sans compte) aux comptes nommés, inviter, donner un rôle et
// des business à chacun. Operia n'envoie aucun email : le lien d'invitation est à transmettre.
const { api, toast, refresh, state } = useApp()
const { me } = usePerson()
const { license, licensed } = useLicense()
const { confirm } = useConfirm()
const { t } = useI18n()

interface Member { id: string, name: string, email: string, role: Role, businesses: string[] | null, owner: boolean, state: 'active' | 'invited' | 'expired', twoFactor: boolean, createdAt: number, seenAt: number }
const team = ref<{ active: boolean, address: string, required: boolean, members: Member[], events: any[] } | null>(null)
const owner = ref({ name: '', email: '', password: '' })
const address = ref('')
const editing = ref<any>(null)
/** Lien d'invitation : montré une seule fois, il n'est enregistré nulle part. */
const link = ref<{ name: string, url: string } | null>(null)
const busy = ref(false)

/** Comptes au-delà de la licence : le propriétaire et les plus anciens passent d'abord, comme sur le serveur. */
const limited = computed(() => new Set((team.value?.members ?? []).toSorted((a, b) => Number(b.owner) - Number(a.owner) || a.createdAt - b.createdAt).slice(license.value?.users ?? Infinity).map(member => member.id)))
const businesses = computed(() => state.value?.businesses ?? [])
const nameOf = (id: string) => businesses.value.find(b => b.id === id)?.name ?? id
const scopeOf = (member: Member) => (member.businesses === null ? t('team.allBusinesses') : member.businesses.map(nameOf).join(', '))
const STATE_TONES = { active: 'green', invited: 'amber', expired: 'red' } as const

function show(value: any) {
  team.value = { ...team.value, ...value }
  address.value = team.value!.address
}

async function load() {
  show(await api('/team'))
}

async function during(work: () => Promise<void>) {
  busy.value = true
  try {
    await work()
  }
  finally {
    busy.value = false
  }
}

const activate = () => during(async () => {
  await api('/team', { method: 'POST', body: owner.value })
  owner.value = { name: '', email: '', password: '' }
  await Promise.all([refresh(), load()])
  toast(t('team.activated'), 'success')
})

const saveAddress = () => during(async () => {
  show(await api('/team/address', { method: 'PUT', body: { address: address.value } }))
  toast(t('team.address.saved'), 'success')
})

const protectedCount = computed(() => team.value?.members.filter(member => member.twoFactor).length ?? 0)
const selfProtected = computed(() => Boolean(team.value?.members.find(member => member.id === me.value.id)?.twoFactor))

async function setRequired(required: boolean) {
  const others = team.value!.members.length - protectedCount.value
  if (!await confirm(required
    ? { title: t('team.policy.confirmTitle'), text: others ? t('team.policy.confirmText', { n: others }, others) : t('team.policy.confirmAll'), label: t('team.policy.require') }
    : { title: t('team.policy.stopTitle'), text: t('team.policy.stopText'), label: t('team.policy.stop'), danger: true })) return
  await during(async () => {
    show(await api('/team/two-factor', { method: 'PUT', body: { required } }))
    toast(t(required ? 'team.policy.on' : 'team.policy.off'), 'success')
  })
}

async function resetTwoFactor() {
  const { id, name } = editing.value
  if (!await confirm({ title: t('team.second.resetTitle'), text: t('team.second.resetText', { name }), label: t('team.second.reset'), danger: true })) return
  await during(async () => {
    show(await api(`/team/members/${id}/two-factor`, { method: 'DELETE' }))
    editing.value = null
    toast(t('team.second.resetDone', { name }), 'success')
  })
}

function open(member?: Member) {
  editing.value = member
    ? { id: member.id, name: member.name, email: member.email, role: member.role, all: member.businesses === null, businesses: [...member.businesses ?? []], state: member.state, twoFactor: member.twoFactor }
    : { id: '', name: '', email: '', role: 'contributor', all: businesses.value.length < 2, businesses: [], state: '', twoFactor: false }
}

const payload = () => {
  const { name, email, role, all, businesses: chosen } = editing.value
  return { name, email, role, businesses: all || role === 'admin' ? null : chosen }
}
const canSave = computed(() => editing.value?.name.trim() && editing.value.email.trim() && (editing.value.all || editing.value.role === 'admin' || editing.value.businesses.length))

function showLink(name: string, code: string) {
  // L'adresse de l'équipe, si elle est réglée : « localhost » ne mène nulle part ailleurs.
  link.value = { name, url: `${team.value?.address || window.location.origin}/#invite=${code}` }
}

const save = () => during(async () => {
  const { id, name } = editing.value
  if (id) await api(`/team/members/${id}`, { method: 'PATCH', body: payload() })
  else showLink(name, (await api('/team/members', { method: 'POST', body: payload() })).code)
  editing.value = null
  await Promise.all([load(), refresh()])
  if (id) toast(t('team.memberSaved'), 'success')
})

const invite = () => during(async () => {
  const { id, name } = editing.value
  const { code } = await api(`/team/members/${id}/invite`, { method: 'POST' })
  editing.value = null
  showLink(name, code)
  await load()
})

async function remove() {
  const { id, name } = editing.value
  if (!await confirm({ title: t('team.removeTitle', { name }), text: t('team.removeText'), label: t('team.remove'), danger: true })) return
  await during(async () => {
    show(await api(`/team/members/${id}`, { method: 'DELETE' }))
    editing.value = null
    await Promise.all([load(), refresh()])
  })
}

async function leave() {
  if (!await confirm({ title: t('team.solo.confirmTitle'), text: t('team.solo.confirmText'), label: t('team.solo.action'), danger: true })) return
  await during(async () => {
    await api('/team', { method: 'DELETE' })
    await Promise.all([refresh(), load()])
    toast(t('team.solo.done'), 'success')
  })
}

async function copyLink() {
  await navigator.clipboard.writeText(link.value!.url)
  toast(t('actions.copied'), 'success')
}

onMounted(load)
useLive(['team.'], load)
</script>

<template>
  <div v-if="team" class="max-w-3xl space-y-5">
    <!-- Mode solo : rien à créer, sauf pour travailler à plusieurs -->
    <section v-if="!team.active" class="card p-5">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><Users class="size-4 text-brand-500" /> {{ t('team.start.title') }}</h2>
      <p class="muted mt-1 text-sm">{{ t('team.start.text') }}</p>
      <ul class="mt-3 list-disc space-y-1 ps-5 text-sm">
        <li v-for="point in ['accounts', 'access', 'journal']" :key="point">{{ t(`team.start.${point}`) }}</li>
      </ul>
      <LicenseNotice feature="team" class="mt-4" />
      <form v-if="licensed('team')" class="mt-4 border-t pt-4" style="border-color: var(--border)" @submit.prevent="activate">
        <p class="text-sm font-medium">{{ t('team.start.owner') }}</p>
        <p class="muted mb-3 text-xs">{{ t('team.start.ownerHint') }}</p>
        <div class="grid gap-3 sm:grid-cols-2">
          <div><label class="label" for="owner-name">{{ t('team.fields.name') }}</label><input id="owner-name" v-model="owner.name" class="input" maxlength="80" autocomplete="name" required dir="auto"></div>
          <div><label class="label" for="owner-email">{{ t('team.fields.email') }}</label><input id="owner-email" v-model="owner.email" class="input" type="email" autocomplete="username" required dir="ltr"></div>
          <PasswordField id="owner-password" v-model="owner.password" fresh :label="t('team.fields.password')" />
        </div>
        <div class="mt-4 flex justify-end"><button class="btn btn-primary" :disabled="busy || !owner.name.trim() || !owner.email.trim() || owner.password.length < 12"><Users class="size-4" /> {{ t('team.start.action') }}</button></div>
      </form>
    </section>

    <template v-else>
      <LicenseNotice feature="team" />
      <section class="card">
        <div class="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h2 class="flex items-center gap-2 text-sm font-semibold"><Users class="size-4 text-brand-500" /> {{ t('team.members', { n: team.members.length }, team.members.length) }}</h2>
          <button class="btn btn-primary" :disabled="!licensed('team')" @click="open()"><UserPlus class="size-4" /> {{ t('team.invite') }}</button>
        </div>
        <ul>
          <li v-for="member in team.members" :key="member.id" class="row-sep flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-xs font-semibold text-brand-700 dark:text-brand-200" aria-hidden="true">{{ initials(member.name) }}</span>
            <div class="min-w-0 flex-1 basis-52">
              <p class="truncate text-sm font-medium"><bdi>{{ member.name }}</bdi> <span v-if="member.id === me.id" class="muted font-normal">({{ t('app.you') }})</span></p>
              <p class="muted truncate text-xs"><bdi dir="ltr">{{ member.email }}</bdi> · <bdi>{{ scopeOf(member) }}</bdi></p>
            </div>
            <ShieldCheck v-if="member.twoFactor" class="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" role="img" :aria-label="t('team.second.memberOn')" :title="t('team.second.memberOn')" />
            <StatusBadge v-if="limited.has(member.id)" :label="t('license.memberLimited')" tone="amber" />
            <span class="badge">{{ member.owner ? t('team.owner') : t(`team.roles.${member.role}.name`) }}</span>
            <StatusBadge v-if="member.state !== 'active'" :label="t(`team.states.${member.state}`)" :tone="STATE_TONES[member.state]" />
            <span v-else class="muted text-xs">{{ t('team.seen', { when: timeAgo(new Date(member.seenAt).toISOString()) }) }}</span>
            <button v-if="!member.owner && member.id !== me.id" class="btn btn-ghost btn-icon" :aria-label="t('team.edit', { name: member.name })" :title="t('actions.edit')" @click="open(member)"><Pencil class="size-4" /></button>
          </li>
        </ul>
      </section>

      <section class="card p-5">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="flex items-center gap-2 text-sm font-semibold"><ShieldCheck class="size-4 text-brand-500" /> {{ t('team.policy.title') }}</h2>
          <StatusBadge :label="t(team.required ? 'team.policy.required' : 'team.policy.optional')" :tone="team.required ? 'green' : 'gray'" />
        </div>
        <p class="muted mt-1 text-sm">{{ t('team.policy.text') }}</p>
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm">{{ t('team.policy.count', { n: protectedCount, total: team.members.length }, protectedCount) }}</p>
          <button v-if="team.required" class="btn" :disabled="busy" @click="setRequired(false)">{{ t('team.policy.stop') }}</button>
          <button v-else-if="selfProtected" class="btn btn-primary" :disabled="busy" @click="setRequired(true)">{{ t('team.policy.require') }}</button>
          <NuxtLink v-else to="/settings?tab=account" class="btn">{{ t('team.policy.ownFirst') }}</NuxtLink>
        </div>
      </section>

      <section class="card p-5">
        <h2 class="flex items-center gap-2 text-sm font-semibold"><Globe class="size-4 text-brand-500" /> {{ t('team.address.title') }}</h2>
        <p class="muted mt-1 text-sm">{{ t('team.address.text') }} <NuxtLink to="/docs?guide=07-equipe" class="underline">{{ t('team.address.guide') }}</NuxtLink></p>
        <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="saveAddress">
          <div class="min-w-0 flex-1 basis-64"><label class="label" for="team-address">{{ t('team.address.label') }}</label><input id="team-address" v-model="address" class="input" inputmode="url" dir="ltr" placeholder="https://operia.example.com"></div>
          <button class="btn" :disabled="busy || address.trim() === team.address"><Check class="size-4" /> {{ t('actions.save') }}</button>
        </form>
        <p class="muted mt-2 text-xs">{{ t(team.address ? 'team.address.set' : 'team.address.none') }}</p>
      </section>

      <section class="card p-5">
        <h2 class="text-sm font-semibold">{{ t('team.rolesTitle') }}</h2>
        <dl class="mt-3 space-y-2 text-sm">
          <div v-for="role in ROLES" :key="role" class="grid gap-x-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt class="font-medium">{{ t(`team.roles.${role}.name`) }}</dt>
            <dd class="muted">{{ t(`team.roles.${role}.text`) }}</dd>
          </div>
        </dl>
      </section>

      <section v-if="team.events.length" class="card">
        <h2 class="px-5 py-3 text-sm font-semibold">{{ t('team.history') }}</h2>
        <ul class="max-h-72 overflow-y-auto">
          <li v-for="event in team.events" :key="event.id" class="row-sep flex flex-wrap items-baseline gap-x-2 px-5 py-2 text-sm">
            <span>{{ eventLabel(event.type) }}</span>
            <bdi v-if="event.payload?.name" class="font-medium">{{ event.payload.name }}</bdi>
            <span class="muted ms-auto text-xs">{{ originLabel(event.actor) }} · {{ timeAgo(event.createdAt) }}</span>
          </li>
        </ul>
      </section>

      <section v-if="me.owner" class="card flex flex-wrap items-center gap-4 p-5">
        <div class="min-w-0 flex-1 basis-64">
          <h2 class="text-sm font-semibold">{{ t('team.solo.title') }}</h2>
          <p class="muted mt-1 text-sm">{{ t('team.solo.text') }}</p>
        </div>
        <button class="btn" :disabled="busy" @click="leave">{{ t('team.solo.action') }}</button>
      </section>
    </template>
    <ReviewAddressCard />

    <Modal :open="Boolean(editing)" :title="editing?.id ? t('team.edit', { name: editing.name }) : t('team.invite')" @close="editing = null">
      <form v-if="editing" id="member-form" class="space-y-4" @submit.prevent="save">
        <div class="grid gap-3 sm:grid-cols-2">
          <div><label class="label" for="member-name">{{ t('team.fields.name') }}</label><input id="member-name" v-model="editing.name" class="input" maxlength="80" autocomplete="off" required dir="auto"></div>
          <div><label class="label" for="member-email">{{ t('team.fields.email') }}</label><input id="member-email" v-model="editing.email" class="input" type="email" autocomplete="off" required dir="ltr"></div>
        </div>
        <fieldset class="space-y-2">
          <legend class="label">{{ t('team.fields.role') }}</legend>
          <label v-for="role in ROLES" :key="role" class="flex items-start gap-2 text-sm"><input v-model="editing.role" type="radio" name="member-role" :value="role" class="mt-1"> <span>{{ t(`team.roles.${role}.name`) }} <span class="muted block text-xs">{{ t(`team.roles.${role}.text`) }}</span></span></label>
        </fieldset>
        <fieldset v-if="editing.role !== 'admin'" class="space-y-2">
          <legend class="label">{{ t('team.fields.businesses') }}</legend>
          <label class="flex items-center gap-2 text-sm"><input v-model="editing.all" type="checkbox"> {{ t('team.allBusinesses') }}</label>
          <div v-if="!editing.all" class="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3" style="border-color: var(--border)">
            <label v-for="item in businesses" :key="item.id" class="flex items-center gap-2 text-sm"><input v-model="editing.businesses" type="checkbox" :value="item.id"> <bdi>{{ item.name }}</bdi></label>
          </div>
        </fieldset>
        <div v-if="editing.id" class="flex flex-wrap gap-2 border-t pt-4" style="border-color: var(--border)">
          <button type="button" class="btn" :disabled="busy" @click="invite"><KeyRound class="size-4" /> {{ t(editing.state === 'active' ? 'team.resetPassword' : 'team.newLink') }}</button>
          <button v-if="editing.twoFactor" type="button" class="btn" :disabled="busy" @click="resetTwoFactor"><ShieldOff class="size-4" /> {{ t('team.second.reset') }}</button>
          <button type="button" class="btn btn-ghost text-red-500" :disabled="busy" @click="remove"><Trash2 class="size-4" /> {{ t('team.remove') }}</button>
        </div>
      </form>
      <template #footer>
        <button class="btn" @click="editing = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" form="member-form" :disabled="busy || !canSave">{{ t(editing?.id ? 'actions.save' : 'team.createLink') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(link)" :title="t('team.link.title', { name: link?.name ?? '' })" @close="link = null">
      <div v-if="link" class="space-y-3">
        <p class="text-sm">{{ t('team.link.text') }}</p>
        <code class="block break-all rounded-lg p-3 text-xs" dir="ltr" style="background: var(--surface-2)">{{ link.url }}</code>
        <p v-if="!team.address" class="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{{ t('team.link.local') }}</p>
        <p class="muted text-xs">{{ t('team.link.once') }}</p>
      </div>
      <template #footer>
        <button class="btn" @click="link = null">{{ t('actions.close') }}</button>
        <button class="btn btn-primary" @click="copyLink"><Copy class="size-4" /> {{ t('actions.copy') }}</button>
      </template>
    </Modal>
  </div>
</template>
