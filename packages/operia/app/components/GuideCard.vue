<script setup lang="ts">
import { ArrowRight, Check, FastForward, Handshake, HelpCircle, ListChecks, MessageSquare, Play, Rocket, Send, ShieldCheck, Sparkles, Target, UserPlus, BarChart3, KeyRound, Wallet } from 'lucide-vue-next'
import type { GuideStep } from '~/composables/useGuide'

// La prochaine action utile, toujours une seule en grand, puis les suivantes. À côté,
// les premiers pas du business tant qu'ils ne sont pas tous faits.
defineProps<{ name?: string }>()
const { t, locale } = useI18n()
const { guide, running, load, run } = useGuide()
const { busy } = useActivity()
const { advancing } = useWorld()
const { openPanel } = useOrchestratorPanel()
const { currentId } = useApp()

const ICONS: Record<string, any> = {
  onboarding: Rocket, deal: Handshake, approval: ShieldCheck, approvals: ShieldCheck, mission: ListChecks, publish: Send, publishAll: Send, results: BarChart3,
  time: FastForward, firstMission: Rocket, task: Play, talking: MessageSquare, decision: FastForward, contact: UserPlus, ownTask: Check, question: HelpCircle,
  goal: Target, measure: Target, model: KeyRound, newMission: Sparkles, budget: Wallet,
}
const first = computed(() => guide.value?.next[0])
const others = computed(() => guide.value?.next.slice(1, 4) ?? [])
/** Un titre qui contient déjà des guillemets reçoit des guillemets de second niveau. */
const nested = (value: string | number) => (typeof value === 'string' ? value.replace(/«[\s\u00A0\u202F]?|“/g, locale.value === 'en' ? '‘' : '“').replace(/[\s\u00A0\u202F]?»|”/g, locale.value === 'en' ? '’' : '”') : value)
const QUOTED = ['approval', 'approvals', 'mission', 'publish', 'task', 'goal']
const text = (step: GuideStep, part: 'title' | 'text' | 'action') => t(`guide.steps.${step.id}.${part}`, QUOTED.includes(step.id) ? Object.fromEntries(Object.entries(step.params).map(([key, value]) => [key, nested(value)])) : step.params)
const checklist = computed(() => guide.value?.checklist ?? [])
const done = computed(() => checklist.value.filter(item => item.done).length)
const started = computed(() => checklist.value.length > 0 && done.value < checklist.value.length)
const isBusy = (step: GuideStep) => running.value === step.id || (step.action?.kind === 'advance' && advancing.value)

onMounted(load)
watch(currentId, load)
useLive(['mission.', 'task.', 'approval.', 'review.', 'outcome.', 'question.', 'prospect.', 'entity.', 'goal.', 'business.', 'simulation.', 'provider.', 'budget.'], load, 500)
</script>

<template>
  <section class="card lm-glow-top lm-sheen overflow-hidden" :aria-label="t('guide.title')">
    <div class="grid" :class="started ? 'lg:grid-cols-[minmax(0,1fr)_18rem]' : ''">
      <div class="min-w-0 p-5 sm:p-6">
        <div class="flex items-center gap-3">
          <span class="lm-orb size-10" :class="busy ? 'is-busy' : ''"><Sparkles class="size-5" /></span>
          <div class="min-w-0">
            <p class="text-sm font-semibold">{{ name ? t('assist.home.greeting', { name }) : t('assist.home.greetingAnonymous') }}</p>
            <p class="muted text-xs" role="status">{{ busy ? t('assist.home.busy') : guide && !first ? t('guide.nothing') : t('guide.subtitle') }}</p>
          </div>
          <button v-if="can('contributor')" class="btn ms-auto" @click="openPanel('chat')"><MessageSquare class="size-4" /> <span class="max-sm:sr-only">{{ t('assist.home.talk') }}</span></button>
        </div>

        <div v-if="!guide" class="mt-5 space-y-2" aria-busy="true"><div class="lm-skeleton h-6 w-2/3" /><div class="lm-skeleton h-4 w-1/2" /></div>
        <template v-else-if="first">
          <div class="mt-5">
            <p class="eyebrow">{{ t('guide.now') }}</p>
            <h2 class="mt-1 text-xl font-semibold tracking-tight text-balance" dir="auto">{{ text(first, 'title') }}</h2>
            <p class="muted mt-1 max-w-2xl text-sm" dir="auto">{{ text(first, 'text') }}</p>
            <button class="btn btn-primary mt-4 min-h-10 px-4" :disabled="Boolean(running) || isBusy(first)" @click="run(first)">
              <component :is="ICONS[first.id] ?? Sparkles" class="size-4" :class="['time', 'decision', 'task'].includes(first.id) ? 'rtl:rotate-180' : ''" />
              {{ isBusy(first) ? t('guide.working') : text(first, 'action') }}
            </button>
          </div>

          <div v-if="others.length" class="mt-5 border-t pt-4" style="border-color: var(--border)">
            <p class="eyebrow mb-1">{{ t('guide.then') }}</p>
            <ul class="-mx-2">
              <li v-for="step in others" :key="step.id">
                <button class="group flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-start text-sm transition hover:bg-[var(--surface-2)] disabled:opacity-60" :disabled="Boolean(running) || isBusy(step)" @click="run(step)">
                  <component :is="ICONS[step.id] ?? Sparkles" class="muted size-4 shrink-0" />
                  <span class="min-w-0 flex-1 truncate" dir="auto">{{ text(step, 'title') }}</span>
                  <span class="hidden shrink-0 text-xs font-medium text-brand-600 sm:inline dark:text-brand-300">{{ isBusy(step) ? t('guide.working') : text(step, 'action') }}</span>
                  <ArrowRight class="muted size-3.5 shrink-0 transition group-hover:translate-x-0.5 rtl:rotate-180" />
                </button>
              </li>
            </ul>
          </div>
        </template>
      </div>

      <!-- Premiers pas : disparaissent une fois tous faits -->
      <aside v-if="started" class="border-t p-5 lg:border-s lg:border-t-0" style="border-color: var(--border); background: color-mix(in srgb, var(--surface-2) 55%, transparent)">
        <div class="flex items-center justify-between gap-2">
          <p class="text-sm font-semibold">{{ t('guide.checklist.title') }}</p>
          <span class="muted text-xs tabular-nums">{{ done }}/{{ checklist.length }}</span>
        </div>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full" style="background: var(--surface-2)" role="progressbar" :aria-valuenow="done" aria-valuemin="0" :aria-valuemax="checklist.length" :aria-label="t('guide.checklist.title')">
          <div class="h-full rounded-full bg-brand-500 transition-all duration-500" :style="{ width: `${(done / checklist.length) * 100}%` }" />
        </div>
        <ol class="-mx-2 mt-3">
          <li v-for="item in checklist" :key="item.id">
            <NuxtLink :to="item.to" class="flex min-h-10 items-center gap-2.5 rounded-lg px-2 text-sm transition hover:bg-[var(--surface-2)]">
              <span class="flex size-5 shrink-0 items-center justify-center rounded-full" :class="item.done ? 'bg-emerald-600 text-white' : 'border-2'" :style="item.done ? '' : 'border-color: var(--border-strong)'">
                <Check v-if="item.done" class="size-3" />
              </span>
              <span :class="item.done ? 'muted' : 'font-medium'">{{ t(`guide.checklist.items.${item.id}`) }}</span>
              <span v-if="item.done" class="sr-only">{{ t('status.done') }}</span>
            </NuxtLink>
          </li>
        </ol>
      </aside>
    </div>
  </section>
</template>
