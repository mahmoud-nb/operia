<script setup lang="ts">
import { X } from 'lucide-vue-next'

const props = withDefaults(defineProps<{ open: boolean, title?: string, size?: 'sm' | 'md' | 'lg' | 'xl' }>(), { size: 'lg' })
const emit = defineEmits<{ close: [] }>()

const width = computed(() => ({ sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' })[props.size])
const dialog = ref<HTMLElement | null>(null)
// Fenêtres empilées (une confirmation par-dessus une fiche) : seule la dernière répond au clavier.
const stack = useState<string[]>('ui.modals', () => [])
const id = useId()
// La confirmation est créée avec la mise en page, donc avant les fiches : sans niveau à elle, elle s'ouvrirait dessous.
const level = computed(() => 65 + Math.max(0, stack.value.indexOf(id)))
let opener: HTMLElement | null = null

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
const focusables = () => [...(dialog.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(element => element.offsetParent !== null)

function onKey(event: KeyboardEvent) {
  if (!props.open || stack.value.at(-1) !== id) return
  if (event.key === 'Escape') {
    event.stopPropagation()
    emit('close')
  }
  else if (event.key === 'Tab') {
    // Le focus reste dans la fenêtre tant qu'elle est ouverte.
    const list = focusables()
    if (!list.length) return
    const inside = dialog.value?.contains(document.activeElement)
    const [first, last] = [list[0]!, list.at(-1)!]
    if (event.shiftKey ? document.activeElement === first || !inside : document.activeElement === last || !inside) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }
}

function release() {
  if (!stack.value.includes(id)) return
  stack.value = stack.value.filter(item => item !== id)
  if (!stack.value.length) document.documentElement.classList.remove('is-modal')
  opener?.focus?.({ preventScroll: true })
  opener = null
}

watch(() => props.open, async (open) => {
  if (!import.meta.client) return
  if (!open) return release()
  opener = document.activeElement as HTMLElement | null
  stack.value = [...stack.value, id]
  document.documentElement.classList.add('is-modal')
  await nextTick()
  // Premier champ de la fenêtre, ou l'action désignée ; sinon la fenêtre elle-même.
  const target = dialog.value?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.value?.querySelector<HTMLElement>('[data-body] :is(input, select, textarea):not([readonly]):not([disabled])')
  ;(target ?? dialog.value)?.focus({ preventScroll: true })
}, { immediate: true })
onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey, true)
  release()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="lm-fade fixed inset-0 flex items-end justify-center overflow-y-auto bg-black/50 backdrop-blur-[2px] sm:items-start sm:p-8" :style="{ zIndex: level }" @mousedown.self="emit('close')">
      <div ref="dialog" class="card lm-pop flex max-h-[92dvh] w-full flex-col outline-none max-sm:rounded-b-none sm:max-h-[calc(100dvh-4rem)]" :class="width" style="box-shadow: var(--shadow-pop)" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1">
        <div class="flex items-center justify-between gap-4 border-b px-5 py-3" style="border-color: var(--border)">
          <h2 class="min-w-0 truncate text-base font-semibold" dir="auto" :title="title">
            <slot name="title">{{ title }}</slot>
          </h2>
          <button class="btn btn-ghost btn-icon -me-2" :aria-label="$t('actions.close')" @click="emit('close')">
            <X class="size-4" />
          </button>
        </div>
        <div data-body class="min-h-0 flex-1 overflow-y-auto p-5">
          <slot />
        </div>
        <div v-if="$slots.footer" class="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3" style="border-color: var(--border)">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>
