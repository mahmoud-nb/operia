<script setup lang="ts">
import { AlertTriangle, CheckCircle2, ExternalLink, Lightbulb, RefreshCw, Sparkles, Wand2 } from 'lucide-vue-next'
import type { Advice } from '~/composables/useAssist'

// Avis de l'orchestrateur sur un élément qui attend l'utilisateur : recommandation,
// points clés, version corrigée ou réponse proposée, sources. Consultatif.
const props = withDefaults(defineProps<{
  subject: 'approval' | 'question'
  id: string
  /** Avis déjà chargé (liste) : évite un appel. */
  initial?: Advice | null
  compact?: boolean
}>(), { initial: undefined, compact: false })
const emit = defineEmits<{ use: [suggestion: string] }>()

const { api, currentId } = useApp()
const { t } = useI18n()

const advice = ref<Advice | null>(props.initial ?? null)
// Un avis encore en préparation dans la liste a pu se terminer depuis : on le relit.
const loaded = ref(props.initial !== undefined && props.initial?.status !== 'pending')
const asking = ref(false)
const showSuggestion = ref(false)

async function load() {
  try {
    advice.value = (await api<{ advice: Advice | null }>(`/advice/${props.subject}/${props.id}`, { silent: true })).advice
  }
  finally {
    loaded.value = true
  }
}

async function ask(force = false) {
  asking.value = true
  try {
    advice.value = await api<Advice>('/advice', { method: 'POST', body: { subject: props.subject, id: props.id, force } })
  }
  finally {
    asking.value = false
  }
}

const VERDICT_TONES: Record<string, Tone> = { approve: 'green', edit: 'amber', reject: 'red', answer: 'green', unknown: 'gray' }
const verdictTone = computed(() => VERDICT_TONES[advice.value?.verdict ?? ''] ?? 'gray')
const useLabel = computed(() => (props.subject === 'question' ? t('assist.advice.useAnswer') : t('assist.advice.useVersion')))

watch(() => props.id, () => {
  advice.value = null
  loaded.value = false
  showSuggestion.value = false
  load()
})
onMounted(() => {
  if (!loaded.value) load()
})
useLiveRaw((event) => {
  if (event.businessId !== currentId.value || event.type !== 'advice.updated') return
  if (event.payload.subjectId === props.id) load()
})
</script>

<template>
  <!-- Question sans avis : une simple proposition d'aide, pour laisser la place à la réponse. -->
  <button v-if="subject === 'question' && !advice" v-show="can('contributor')" class="btn text-xs text-brand-600 dark:text-brand-300" :disabled="asking || !loaded" :title="t('assist.advice.noneQuestion')" @click="ask()">
    <Sparkles class="size-3.5" :class="asking ? 'animate-pulse' : ''" /> {{ t('assist.advice.askAnswer') }}
  </button>
  <section v-else class="lm-glow-top overflow-hidden rounded-xl border" style="border-color: color-mix(in srgb, rgb(var(--accent-rgb)) 28%, var(--border))" :aria-label="t('assist.advice.title')">
    <header class="flex flex-wrap items-center gap-2 px-4 pt-3">
      <span class="lm-orb size-6" :class="advice?.status === 'pending' ? 'is-busy' : ''"><Sparkles class="size-3.5" /></span>
      <p class="text-sm font-semibold">{{ t('assist.advice.title') }}</p>
      <StatusBadge v-if="advice?.status === 'ready' && advice.verdict" :label="t(`assist.advice.verdicts.${advice.verdict}`)" :tone="verdictTone" />
      <button v-if="advice && advice.status !== 'pending'" v-show="can('contributor')" class="btn btn-ghost ms-auto !px-2 !py-1 text-xs" :disabled="asking" :title="t('assist.advice.refresh')" @click="ask(true)">
        <RefreshCw class="size-3.5" :class="asking ? 'animate-spin' : ''" /> <span class="hidden sm:inline">{{ t('assist.advice.refresh') }}</span>
      </button>
    </header>

    <div class="px-4 pt-2 pb-3.5">
      <!-- Pas encore d'avis -->
      <template v-if="loaded && !advice">
        <p class="muted text-sm">{{ t('assist.advice.noneApproval') }}</p>
        <button v-if="can('contributor')" class="btn mt-2.5 !py-1.5 text-xs font-semibold text-brand-600 dark:text-brand-300" :disabled="asking" @click="ask()">
          <Sparkles class="size-3.5" /> {{ t('assist.advice.ask') }}
        </button>
      </template>

      <!-- Chargement ou préparation -->
      <div v-else-if="!loaded || advice?.status === 'pending'" class="space-y-2" aria-busy="true">
        <p v-if="advice?.status === 'pending'" class="muted text-xs">{{ t('assist.advice.pending') }}</p>
        <div class="lm-skeleton h-3 w-11/12" />
        <div class="lm-skeleton h-3 w-8/12" />
        <div v-if="!compact" class="lm-skeleton h-3 w-9/12" />
      </div>

      <!-- Échec -->
      <template v-else-if="advice?.status === 'failed'">
        <p class="text-sm text-red-600 dark:text-red-400">{{ t('assist.advice.failed') }}</p>
        <p v-if="advice.error" class="muted mt-0.5 line-clamp-2 text-xs">{{ advice.error }}</p>
        <button v-if="can('contributor')" class="btn mt-2 !py-1 text-xs" :disabled="asking" @click="ask(true)"><RefreshCw class="size-3.5" /> {{ t('assist.advice.retry') }}</button>
      </template>

      <!-- Avis prêt -->
      <template v-else-if="advice">
        <p class="text-sm leading-relaxed" dir="auto">{{ advice.summary }}</p>
        <ul v-if="advice.points.length && !compact" class="mt-2.5 space-y-1.5">
          <li v-for="(point, index) in advice.points" :key="index" class="flex items-start gap-2 text-sm" dir="auto">
            <CheckCircle2 v-if="point.kind === 'ok'" class="mt-0.5 size-4 shrink-0 text-emerald-500" :aria-label="t('assist.advice.kinds.ok')" />
            <AlertTriangle v-else-if="point.kind === 'warn'" class="mt-0.5 size-4 shrink-0 text-amber-500" :aria-label="t('assist.advice.kinds.warn')" />
            <Lightbulb v-else class="mt-0.5 size-4 shrink-0 text-brand-500" :aria-label="t('assist.advice.kinds.tip')" />
            <span>{{ point.text }}</span>
          </li>
        </ul>

        <div v-if="advice.suggestion" class="mt-3">
          <div class="flex flex-wrap items-center gap-2">
            <button v-if="can('contributor')" class="btn !py-1.5 text-xs font-semibold text-brand-600 dark:text-brand-300" @click="emit('use', advice.suggestion)"><Wand2 class="size-3.5" /> {{ useLabel }}</button>
            <button class="btn btn-ghost !py-1.5 text-xs" :aria-expanded="showSuggestion" @click="showSuggestion = !showSuggestion">
              {{ showSuggestion ? t('assist.advice.hide') : t('assist.advice.preview') }}
            </button>
          </div>
          <pre v-if="showSuggestion" class="lm-fade mt-2 max-h-64 overflow-y-auto rounded-lg p-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap" dir="auto" style="background: var(--surface-2)">{{ advice.suggestion }}</pre>
        </div>

        <div v-if="advice.sources.length && !compact" class="mt-3">
          <p class="eyebrow mb-1">{{ t('assist.advice.sources') }}</p>
          <ul class="space-y-0.5">
            <li v-for="source in advice.sources" :key="source.url">
              <a :href="source.url" target="_blank" rel="noopener noreferrer" class="inline-flex max-w-full items-center gap-1 text-xs text-brand-600 hover:underline dark:text-brand-300">
                <ExternalLink class="size-3 shrink-0" /><span class="truncate" dir="auto">{{ source.title || source.url }}</span>
              </a>
            </li>
          </ul>
        </div>
        <p class="muted mt-2.5 text-[11px]">{{ t('assist.advice.disclaimer') }}</p>
      </template>
    </div>
  </section>
</template>
