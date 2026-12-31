<script setup lang="ts">
import { ArrowLeft, Copy, ExternalLink, Link2, Mail, Plus, Send, Trash2 } from 'lucide-vue-next'

// Envoyer des contenus à relire à un client : un lien, sans compte, qui n'ouvre que ces
// contenus. Operia n'envoie aucun message : le lien ou le texte prêt sont à transmettre.
const emit = defineEmits<{ changed: [] }>()
const { api, currentId, toast } = useApp()
const { confirm } = useConfirm()
const { licensed } = useLicense()
const { t } = useI18n()

interface Item { approvalId: string, title: string, status: string, answer: Review['answer'], changed: boolean }
interface Link { id: string, recipient: string, state: 'active' | 'expired' | 'revoked', createdBy: string, createdAt: string, expiresAt: string, seenAt: string | null, items: Item[] }

const view = ref<'' | 'list' | 'send' | 'link'>('')
const data = ref<{ sender: string, address: string, days: number[], links: Link[] } | null>(null)
const contents = ref<any[]>([])
const form = ref({ target: '', recipient: '', sender: '', message: '', days: 14, approvals: [] as string[] })
const invite = ref<{ recipient: string, address: string, code: string, text: string } | null>(null)
const busy = ref(false)

const active = computed(() => (data.value?.links ?? []).filter(link => link.state === 'active'))
/** Contenus qui ne figurent pas déjà dans le lien choisi. */
const choices = computed(() => {
  const present = new Set(active.value.find(link => link.id === form.value.target)?.items.map(item => item.approvalId))
  return contents.value.filter(item => !present.has(item.id))
})
const chosen = computed(() => choices.value.filter(item => form.value.approvals.includes(item.id)).map(item => item.id))
const canSend = computed(() => licensed('reviews') && chosen.value.length > 0 && (form.value.target || form.value.recipient.trim()))
const url = computed(() => (invite.value ? `${invite.value.address || window.location.origin}/review#${invite.value.code}` : ''))
const text = computed(() => invite.value?.text.replace('{url}', url.value) ?? '')
const title = computed(() => (view.value === 'link' ? t('approvals.review.linkTitle', { name: invite.value?.recipient ?? '' }) : t(view.value === 'send' ? 'approvals.review.send' : 'approvals.review.title')))
const STATE_TONES = { active: 'green', expired: 'gray', revoked: 'gray' } as const

async function load() {
  const [links, approvals] = await Promise.all([api('/reviews'), api('/approvals', { query: { status: 'pending' } })])
  data.value = links
  contents.value = approvals.items.filter((item: any) => item.reviewable)
}

async function openList() {
  await load()
  view.value = 'list'
}

/** Sans contenu désigné, tout ce qui attend et n'est encore chez aucun client. */
async function openSend(ids?: string[]) {
  await load()
  const first = contents.value.find(item => item.id === ids?.[0])
  // Déjà chez un client : le même lien montre le texte à jour, il suffit de le prévenir.
  const sent = active.value.find(link => link.items.some(item => item.approvalId === first?.id))
  if (sent) return show(sent)
  // Une nouvelle version repart vers le client qui a demandé la correction.
  const previous = first?.payload?.revisionOf
  const target = active.value.find(link => link.items.some(item => item.approvalId === previous))?.id ?? ''
  form.value = {
    target,
    recipient: data.value!.links[0]?.recipient ?? '',
    sender: data.value!.sender,
    message: '',
    days: 14,
    approvals: ids ?? contents.value.filter(item => !item.reviews.length).map(item => item.id),
  }
  view.value = 'send'
}
defineExpose({ openList, openSend })

async function during(work: () => Promise<void>) {
  busy.value = true
  try {
    await work()
  }
  finally {
    busy.value = false
  }
}

const send = () => during(async () => {
  const { target, recipient, sender, message, days } = form.value
  invite.value = target
    ? await api(`/reviews/${target}/items`, { method: 'POST', body: { approvals: chosen.value } })
    : await api('/reviews', { method: 'POST', body: { recipient, sender, message, days, approvals: chosen.value } })
  view.value = 'link'
  emit('changed')
})

function show(link: Link) {
  return during(async () => {
    invite.value = await api(`/reviews/${link.id}/invite`, { method: 'POST' })
    view.value = 'link'
  })
}

async function revoke(link: Link) {
  if (!await confirm({ title: t('approvals.review.revokeTitle', { name: link.recipient }), text: t('approvals.review.revokeText'), label: t('approvals.review.revoke'), danger: true })) return
  await during(async () => {
    await api(`/reviews/${link.id}`, { method: 'DELETE' })
    await load()
    emit('changed')
  })
}

async function copy(value: string) {
  await navigator.clipboard.writeText(value)
  toast(t('actions.copied'), 'success')
}

const progress = (link: Link) => {
  const count = (test: (item: Item) => boolean) => link.items.filter(test).length
  const parts = [t('approvals.review.contents', { n: link.items.length }, link.items.length)]
  const [approved, changes] = [count(item => item.answer === 'approved'), count(item => item.answer === 'changes')]
  if (approved) parts.push(t('approvals.review.accepted', { n: approved }, approved))
  if (changes) parts.push(t('approvals.review.toCorrect', { n: changes }, changes))
  return parts.join(' · ')
}

watch(currentId, () => { view.value = '' })
useLive(['review.', 'approval.'], () => { if (view.value === 'list') load() })
</script>

<template>
  <Modal :open="Boolean(view)" :title="title" size="lg" @close="view = ''">
    <!-- Liens déjà envoyés -->
    <div v-if="view === 'list' && data" class="space-y-4">
      <p class="muted text-sm">{{ t('approvals.review.intro') }}</p>
      <p v-if="!data.links.length" class="rounded-lg px-4 py-6 text-center text-sm" style="background: var(--surface-2)">{{ t('approvals.review.none') }}</p>
      <ul v-else class="rounded-xl border" style="border-color: var(--border)">
        <li v-for="(link, index) in data.links" :key="link.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" :class="index ? 'row-sep' : ''">
          <div class="min-w-0 flex-1 basis-60">
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium"><bdi>{{ link.recipient }}</bdi> <StatusBadge :label="t(`approvals.review.states.${link.state}`)" :tone="STATE_TONES[link.state]" /></p>
            <p class="muted text-xs">{{ progress(link) }}</p>
            <p class="muted text-xs">
              {{ link.seenAt ? t('approvals.review.seen', { when: timeAgo(link.seenAt) }) : t('approvals.review.unseen') }}
              <template v-if="link.state === 'active'"> · {{ t('approvals.review.until', { date: formatDay(link.expiresAt) }) }}</template>
            </p>
          </div>
          <template v-if="link.state === 'active'">
            <button class="btn" :disabled="busy" @click="show(link)"><Link2 class="size-4" /> {{ t('approvals.review.showLink') }}</button>
            <button class="btn btn-ghost btn-icon" :disabled="busy" :aria-label="t('approvals.review.revokeOf', { name: link.recipient })" :title="t('approvals.review.revoke')" @click="revoke(link)"><Trash2 class="size-4" /></button>
          </template>
        </li>
      </ul>
    </div>

    <!-- Contenus à envoyer, et à qui -->
    <form v-else-if="view === 'send'" id="review-form" class="space-y-4" @submit.prevent="send">
      <LicenseNotice feature="reviews" />
      <p class="muted text-sm">{{ t('approvals.review.intro') }}</p>
      <div v-if="active.length">
        <label class="label" for="review-target">{{ t('approvals.review.target') }}</label>
        <select id="review-target" v-model="form.target" class="input">
          <option value="">{{ t('approvals.review.newLink') }}</option>
          <option v-for="link in active" :key="link.id" :value="link.id">{{ t('approvals.review.existing', { name: link.recipient, date: formatDay(link.expiresAt) }) }}</option>
        </select>
        <p v-if="form.target" class="muted mt-1 text-xs">{{ t('approvals.review.existingHint') }}</p>
      </div>
      <template v-if="!form.target">
        <div class="grid gap-3 sm:grid-cols-2">
          <div><label class="label" for="review-recipient">{{ t('approvals.review.recipient') }}</label><input id="review-recipient" v-model="form.recipient" class="input" maxlength="80" autocomplete="off" required dir="auto" :placeholder="t('approvals.review.recipientPlaceholder')"></div>
          <div><label class="label" for="review-sender">{{ t('approvals.review.sender') }}</label><input id="review-sender" v-model="form.sender" class="input" maxlength="120" autocomplete="organization" dir="auto" :placeholder="t('approvals.review.senderPlaceholder')"></div>
        </div>
        <div><label class="label" for="review-message">{{ t('approvals.review.message') }}</label><textarea id="review-message" v-model="form.message" class="input" rows="2" maxlength="1000" dir="auto" /></div>
        <div>
          <label class="label" for="review-days">{{ t('approvals.review.validity') }}</label>
          <select id="review-days" v-model="form.days" class="input sm:w-60"><option v-for="days in data?.days" :key="days" :value="days">{{ t('approvals.review.days', { n: days }) }}</option></select>
        </div>
      </template>
      <fieldset>
        <legend class="label">{{ t('approvals.review.choose') }}</legend>
        <p v-if="!choices.length" class="muted text-sm">{{ t('approvals.review.nothing') }}</p>
        <div v-else class="max-h-60 space-y-2 overflow-y-auto rounded-lg border p-3" style="border-color: var(--border)">
          <label v-for="item in choices" :key="item.id" class="flex items-start gap-2 text-sm">
            <input v-model="form.approvals" type="checkbox" class="mt-1" :value="item.id">
            <span class="min-w-0"><span dir="auto">{{ item.title }}</span> <span class="muted text-xs">{{ [approvalTypeLabel(item.type), item.type !== 'email' && item.payload?.channel].filter(Boolean).join(' · ') }}</span></span>
          </label>
        </div>
      </fieldset>
    </form>

    <!-- Le lien, à transmettre soi-même -->
    <div v-else-if="view === 'link' && invite" class="space-y-4">
      <p v-if="!invite.address" class="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
        {{ t('approvals.review.noAddress') }}
        <NuxtLink v-if="can('admin')" to="/settings?tab=team" class="underline">{{ t('approvals.review.setAddress') }}</NuxtLink>
      </p>
      <p class="text-sm">{{ t('approvals.review.handOver') }}</p>
      <code class="block break-all rounded-lg p-3 text-xs" dir="ltr" style="background: var(--surface-2)">{{ url }}</code>
      <div>
        <p class="label">{{ t('approvals.review.readyText') }}</p>
        <p class="whitespace-pre-wrap break-words rounded-lg p-3 text-sm" dir="auto" style="background: var(--surface-2)">{{ text }}</p>
      </div>
      <p class="muted text-xs">{{ t('approvals.review.anyone') }}</p>
    </div>

    <template #footer>
      <template v-if="view === 'list'">
        <button class="btn" @click="view = ''">{{ t('actions.close') }}</button>
        <button class="btn btn-primary" @click="openSend()"><Plus class="size-4" /> {{ t('approvals.review.send') }}</button>
      </template>
      <template v-else-if="view === 'send'">
        <button class="btn" @click="view = ''">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" form="review-form" :disabled="busy || !canSend"><Send class="size-4 rtl:-scale-x-100" /> {{ t(form.target ? 'approvals.review.addToLink' : 'approvals.review.createLink') }}</button>
      </template>
      <template v-else>
        <button class="btn btn-ghost me-auto" @click="openList"><ArrowLeft class="size-4 rtl:rotate-180" /> {{ t('approvals.review.allLinks') }}</button>
        <a class="btn" :href="`/review#${invite?.code}`" target="_blank" rel="noopener"><ExternalLink class="size-4" /> {{ t('approvals.review.preview') }}</a>
        <button class="btn" @click="copy(url)"><Copy class="size-4" /> {{ t('approvals.review.copyLink') }}</button>
        <button class="btn btn-primary" @click="copy(text)"><Mail class="size-4" /> {{ t('approvals.review.copyText') }}</button>
      </template>
    </template>
  </Modal>
</template>
