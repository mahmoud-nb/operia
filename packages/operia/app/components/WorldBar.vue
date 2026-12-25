<script setup lang="ts">
import { ArrowRight, BarChart3, ChevronDown, CalendarCheck, FastForward, FileText, FlaskConical, Handshake, Inbox, MailX, Megaphone, MessageSquareReply, Scale, Clock } from 'lucide-vue-next'
import type { WorldEvent } from '~/composables/useGuide'

// Marché simulé (aucun modèle IA configuré) : le temps avance sur demande, et le
// marché réagit à ce qui a été publié, envoyé ou négocié.
const { world, advancing, load, advance } = useWorld()
const { currentId } = useApp()
const { t } = useI18n()

const STEPS = [{ days: 1, key: 'day' }, { days: 7, key: 'week' }, { days: 30, key: 'month' }]
const ICONS: Record<WorldEvent['kind'], any> = {
  post: Megaphone, page: FileText, reply: MessageSquareReply, meeting: CalendarCheck, refusal: MailX, silence: Clock,
  lead: Inbox, deal: Handshake, hesitation: Scale, indicator: BarChart3,
}
const TONES = { good: 'text-emerald-600 dark:text-emerald-400', neutral: 'muted', bad: 'text-red-600 dark:text-red-400' }
const expanded = ref(false)
const all = ref(false)
const pending = ref(0)
const events = computed(() => world.value?.report?.events ?? [])
const shown = computed(() => (all.value ? events.value : events.value.slice(0, 5)))
const headline = computed(() => {
  if (!world.value) return ''
  if (advancing.value) return t('world.advancing')
  if (world.value.report) return events.value.length ? t('world.happened', { n: events.value.length }, events.value.length) : t('world.nothing')
  return world.value.waiting ? t('world.waiting', { n: world.value.waiting }, world.value.waiting) : t('world.idle')
})

async function go(days: number) {
  pending.value = days
  if (await advance(days)) {
    expanded.value = true
    all.value = false
  }
  pending.value = 0
}

onMounted(async () => {
  await load()
  // Le temps vient d'avancer depuis une autre page : le compte rendu est déjà déplié.
  const at = world.value?.report?.at
  if (at && Date.now() - Date.parse(at) < 60_000) expanded.value = true
})
watch(currentId, () => {
  expanded.value = false
  load()
})
useLive(['simulation.', 'outcome.', 'provider.', 'approval.completed'], load, 400)
</script>

<template>
  <section v-if="world?.enabled" class="card" :aria-label="t('world.title')">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
      <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300"><FlaskConical class="size-4" /></span>
      <div class="min-w-0 flex-1 basis-56">
        <p class="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {{ t('world.title') }}
          <span class="badge tabular-nums">{{ t('world.day', { n: world.day }) }}</span>
          <span v-if="world.demo" class="badge">{{ t('world.demo') }}</span>
        </p>
        <p class="muted text-xs" role="status">{{ headline }}</p>
      </div>
      <div v-if="can('contributor')" class="flex items-center gap-1.5" role="group" :aria-label="t('world.advance')">
        <span class="muted hidden items-center gap-1 text-xs md:flex"><FastForward class="size-3.5 rtl:rotate-180" /> {{ t('world.advance') }}</span>
        <button v-if="can('contributor')" v-for="step in STEPS" :key="step.days" class="btn min-h-10 sm:min-h-9" :disabled="advancing" :aria-busy="pending === step.days" @click="go(step.days)">
          <span v-if="pending === step.days && advancing" class="lm-pulse is-sm" /> {{ t(`world.steps.${step.key}`) }}
        </button>
      </div>
      <button v-if="events.length" class="btn btn-ghost btn-icon" :aria-expanded="expanded" :aria-label="t('world.toggle')" :title="t('world.toggle')" @click="expanded = !expanded">
        <ChevronDown class="size-4 transition-transform" :class="expanded ? 'rotate-180' : ''" />
      </button>
    </div>

    <ul v-if="expanded && events.length" class="lm-enter row-sep py-1">
      <li v-for="(event, index) in shown" :key="index">
        <component :is="event.to ? 'button' : 'div'" class="group flex w-full items-start gap-3 px-4 py-2 text-start" :class="event.to ? 'hover:bg-[var(--surface-2)]' : ''" @click="event.to && navigateTo(event.to)">
          <component :is="ICONS[event.kind]" class="mt-0.5 size-4 shrink-0" :class="TONES[event.tone]" />
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-medium" dir="auto">{{ event.title }}</span>
            <span v-if="event.detail" class="muted line-clamp-2 text-xs" dir="auto">{{ event.detail }}</span>
          </span>
          <ArrowRight v-if="event.to" class="muted mt-1 size-3.5 shrink-0 opacity-0 transition group-hover:opacity-100 rtl:rotate-180" />
        </component>
      </li>
      <li v-if="events.length > 5" class="px-4 py-1.5">
        <button class="min-h-8 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" @click="all = !all">{{ all ? t('world.less') : t('world.more', { n: events.length - 5 }) }}</button>
      </li>
    </ul>
  </section>

  <!-- Un vrai modèle est en place : rappeler ce qui reste d'inventé -->
  <section v-else-if="world?.simulated && !world.demo" class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/15 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
    <span>{{ t('world.leftover', { n: world.simulated }) }}</span>
    <NuxtLink to="/settings?tab=business" class="btn">{{ t('world.leftoverAction') }}</NuxtLink>
  </section>
</template>
