<script setup lang="ts">
import { ArrowRight, CornerDownLeft, Inbox, MessageSquarePlus, Moon, Plus, Search, Sparkles } from 'lucide-vue-next'
import type { Component } from 'vue'

// Palette de commandes (Ctrl/⌘ + K) : aller à une page, lancer une action, ou
// poser directement une question à l'orchestrateur.
const emit = defineEmits<{ toggleTheme: [] }>()

const { t } = useI18n()
const { palette, openPanel } = useOrchestratorPanel()

const query = ref('')
const active = ref(0)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)

interface Command { id: string, label: string, hint?: string, icon: Component, keywords?: string, run: () => void }

const commands = computed<Command[]>(() => {
  const q = query.value.trim()
  const pages: Command[] = allowed(ALL_NAV).map(page => ({
    id: `page:${page.to}`, label: t(`nav.${page.id}`), hint: t('assist.palette.page'), icon: page.icon, keywords: t(`nav.keywords.${page.id}`), run: () => navigateTo(page.to),
  }))
  // Endroits précis (résultats, coûts, objectifs…) : seulement quand on les cherche.
  const shortcuts: Command[] = allowed(SHORTCUTS).map(item => ({
    id: `shortcut:${item.id}`, label: t(`nav.shortcuts.${item.id}.label`), hint: t('assist.palette.page'), icon: item.icon, keywords: t(`nav.shortcuts.${item.id}.keywords`), run: () => navigateTo(item.to),
  }))
  const actions: Command[] = [
    { id: 'inbox', label: t('assist.palette.inbox'), hint: t('assist.palette.action'), icon: Inbox, run: () => openPanel('inbox') },
    ...(can('contributor') ? [{ id: 'chat', label: t('assist.palette.newChat'), hint: t('assist.palette.action'), icon: MessageSquarePlus, run: () => navigateTo('/chat?new=1') }] : []),
    ...(can('admin') ? [{ id: 'business', label: t('nav.newBusiness'), hint: t('assist.palette.action'), icon: Plus, run: () => navigateTo('/onboarding?new=1') }] : []),
    { id: 'theme', label: t('assist.palette.theme'), hint: t('assist.palette.action'), icon: Moon, run: () => emit('toggleTheme') },
  ]
  const matches = q
    ? [...pages, ...shortcuts, ...actions]
        .map(command => ({ command, rank: matchRank(q, command.label, command.keywords) }))
        .filter(match => match.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .map(match => match.command)
    : [...pages, ...actions]
  // Une question libre va toujours à l'orchestrateur, en tête quand rien ne correspond.
  if (q) {
    const ask: Command = { id: 'ask', label: t('assist.palette.ask', { text: q }), hint: t('assist.palette.orchestrator'), icon: Sparkles, run: () => openPanel('chat', q) }
    return matches.length ? [...matches, ask] : [ask]
  }
  return matches
})

function close() {
  palette.value = false
}

function run(command?: Command) {
  if (!command) return
  close()
  command.run()
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    active.value = (active.value + 1) % Math.max(1, commands.value.length)
  }
  else if (event.key === 'ArrowUp') {
    event.preventDefault()
    active.value = (active.value - 1 + commands.value.length) % Math.max(1, commands.value.length)
  }
  else if (event.key === 'Enter') {
    event.preventDefault()
    run(commands.value[active.value])
  }
  else if (event.key === 'Escape') {
    close()
  }
}

watch(query, () => { active.value = 0 })
watch(active, async () => {
  await nextTick()
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})
watch(palette, async (value) => {
  if (!value) return
  query.value = ''
  active.value = 0
  await nextTick()
  input.value?.focus()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="palette" class="lm-fade fixed inset-0 z-[80] flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-sm" @mousedown.self="close">
      <div class="lm-pop w-full max-w-xl overflow-hidden rounded-2xl border" style="background: var(--overlay); border-color: var(--border-strong); box-shadow: var(--shadow-pop), 0 0 120px -50px rgb(var(--accent-rgb) / 0.45)" role="dialog" aria-modal="true" :aria-label="t('assist.palette.title')">
        <div class="flex h-14 items-center gap-3 border-b px-4" style="border-color: var(--border)">
          <Search class="muted size-[18px] shrink-0" />
          <input
            ref="input"
            v-model="query"
            class="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            :placeholder="t('assist.palette.placeholder')"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            :aria-activedescendant="commands[active] ? `palette-${active}` : undefined"
            @keydown="onKey"
          >
          <span class="kbd">Esc</span>
        </div>
        <ul id="palette-list" ref="list" class="max-h-[min(52vh,420px)] overflow-y-auto p-2" role="listbox">
          <li
            v-for="(command, index) in commands"
            :id="`palette-${index}`"
            :key="command.id"
            role="option"
            :aria-selected="index === active"
            class="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm"
            :class="index === active ? 'bg-[var(--surface-2)] text-[var(--text)]' : 'muted'"
            @mousemove="active = index"
            @click="run(command)"
          >
            <span v-if="index === active" class="absolute inset-y-2 start-0 w-0.5 rounded-full" style="background: rgb(var(--accent-rgb))" />
            <component :is="command.icon" class="size-4 shrink-0" :class="command.id === 'ask' ? 'text-brand-500' : ''" />
            <span class="min-w-0 flex-1 truncate" dir="auto">{{ command.label }}</span>
            <span class="text-[11px]">{{ command.hint }}</span>
            <ArrowRight v-if="index === active" class="size-3.5 rtl:rotate-180" />
          </li>
        </ul>
        <div class="muted flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-2 text-[11px]" style="border-color: var(--border)">
          <span class="inline-flex items-center gap-1"><span class="kbd">↑</span><span class="kbd">↓</span> {{ t('assist.palette.move') }}</span>
          <span class="inline-flex items-center gap-1"><span class="kbd"><CornerDownLeft class="size-3" /></span> {{ t('assist.palette.open') }}</span>
          <span class="ms-auto">{{ t('assist.palette.tip') }}</span>
        </div>
      </div>
    </div>
  </Teleport>
</template>
