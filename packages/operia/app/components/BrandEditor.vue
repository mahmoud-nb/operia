<script setup lang="ts">
import { ImageUp, Trash2 } from 'lucide-vue-next'
import { readLogo } from '~/utils/logo'

// Marque des rapports : logo, nom, couleur et coordonnées de l'agence. L'aperçu vient du
// serveur, avec le même moteur que les vrais rapports.
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()
const { api, toast } = useApp()
const { licensed } = useLicense()
const { t } = useI18n()

interface Brand { name: string, color: string, contact: string, logo: string }
const DEFAULT_COLOR = '#2b41ea'
const PAGE_WIDTH = 794
/** Assez haut pour voir tout l'exemple, jusqu'aux coordonnées en bas de page. */
const PAGE_HEIGHT = 880

const brand = ref<Brand | null>(null)
const html = ref('')
const busy = ref(false)
const file = ref<HTMLInputElement | null>(null)
const frame = ref<HTMLElement | null>(null)
const scale = ref(0.6)
let timer: ReturnType<typeof setTimeout> | null = null
let latest = 0

/** Sans licence, il reste possible de tout effacer. */
const locked = computed(() => !licensed('brand') && Object.values(brand.value ?? {}).some(Boolean))
const validColor = computed(() => !brand.value?.color || /^#[0-9a-f]{6}$/i.test(brand.value.color.trim()))

async function preview() {
  if (!brand.value || !validColor.value) return
  // Seule la réponse à la dernière saisie compte.
  const mine = ++latest
  const result = await api('/report-brand/preview', { method: 'POST', body: brand.value })
  if (mine === latest) html.value = result.html
}

const resize = import.meta.client ? new ResizeObserver(([entry]) => { scale.value = entry!.contentRect.width / PAGE_WIDTH }) : null
watch(frame, (element, previous) => {
  if (previous) resize?.unobserve(previous)
  if (element) resize?.observe(element)
})
onBeforeUnmount(() => {
  resize?.disconnect()
  if (timer) clearTimeout(timer)
})

watch(open, async (shown) => {
  if (!shown) return
  brand.value = null
  html.value = ''
  brand.value = await api('/report-brand')
}, { immediate: true })
watch(brand, (_, previous) => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(preview, previous ? 300 : 0)
}, { deep: true })

async function choose(event: Event) {
  const input = event.target as HTMLInputElement
  const chosen = input.files?.[0]
  input.value = ''
  if (!chosen || !brand.value) return
  const logo = await readLogo(chosen)
  if (!logo) return toast(t('reports.brand.unreadable'), 'error')
  // Un logo refusé par le serveur ne remplace pas le précédent.
  await api('/report-brand/preview', { method: 'POST', body: { ...brand.value, color: '', logo } })
  brand.value.logo = logo
}

async function save() {
  busy.value = true
  try {
    await api('/report-brand', { method: 'PUT', body: brand.value! })
    toast(t('reports.brand.saved'), 'success')
    open.value = false
    emit('saved')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal :open="open" size="xl" :title="t('reports.brand.title')" @close="open = false">
    <div v-if="brand" class="grid gap-6 md:grid-cols-[19rem_minmax(0,1fr)]">
      <form id="brand-form" class="space-y-4" @submit.prevent="save">
        <p class="muted text-sm leading-relaxed">{{ t('reports.brand.text') }}</p>
        <LicenseNotice feature="brand" />
        <div>
          <span id="brand-logo" class="label">{{ t('reports.brand.logo') }}</span>
          <div v-if="brand.logo" class="mb-2 flex h-20 items-center justify-center rounded-lg border bg-white p-3" style="border-color: var(--border)"><img :src="brand.logo" :alt="brand.name || t('reports.brand.logo')" class="max-h-full max-w-full object-contain"></div>
          <div class="flex flex-wrap gap-2" role="group" aria-labelledby="brand-logo">
            <button type="button" class="btn" @click="file?.click()"><ImageUp class="size-4" /> {{ t(brand.logo ? 'reports.brand.replace' : 'reports.brand.choose') }}</button>
            <button v-if="brand.logo" type="button" class="btn btn-ghost" @click="brand.logo = ''"><Trash2 class="size-4" /> {{ t('reports.brand.remove') }}</button>
          </div>
          <input ref="file" type="file" class="hidden" accept="image/png,image/jpeg,image/webp,image/svg+xml" :aria-label="t('reports.brand.logo')" @change="choose">
          <p class="muted mt-1 text-xs">{{ t('reports.brand.logoHint') }}</p>
        </div>
        <div><label class="label" for="brand-name">{{ t('reports.brand.name') }}</label><input id="brand-name" v-model="brand.name" class="input" maxlength="80" dir="auto" autocomplete="organization"></div>
        <div>
          <label class="label" for="brand-color">{{ t('reports.brand.color') }}</label>
          <div class="flex items-center gap-2">
            <input type="color" class="h-10 w-12 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1" style="border-color: var(--border)" :value="validColor && brand.color ? brand.color.trim() : DEFAULT_COLOR" :aria-label="t('reports.brand.pick')" @input="brand.color = ($event.target as HTMLInputElement).value">
            <input id="brand-color" v-model="brand.color" class="input font-mono" dir="ltr" maxlength="7" :placeholder="DEFAULT_COLOR" :aria-invalid="!validColor" spellcheck="false" autocomplete="off">
          </div>
          <p class="mt-1 text-xs" :class="validColor ? 'muted' : 'text-red-600 dark:text-red-400'">{{ t(validColor ? 'reports.brand.colorHint' : 'reports.brand.colorInvalid') }}</p>
        </div>
        <div><label class="label" for="brand-contact">{{ t('reports.brand.contact') }}</label><input id="brand-contact" v-model="brand.contact" class="input" maxlength="160" dir="auto" :placeholder="t('reports.brand.contactPlaceholder')"><p class="muted mt-1 text-xs">{{ t('reports.brand.contactHint') }}</p></div>
      </form>
      <div class="min-w-0">
        <p class="label">{{ t('reports.brand.preview') }}</p>
        <!-- La page garde sa largeur d'impression et se réduit à la place disponible. -->
        <div ref="frame" class="overflow-hidden rounded-lg border bg-white" style="border-color: var(--border)" :style="{ height: `${Math.round(PAGE_HEIGHT * scale)}px` }">
          <iframe v-if="html" :srcdoc="html" sandbox="" tabindex="-1" class="origin-top-left border-0 rtl:origin-top-right" :style="{ width: `${PAGE_WIDTH}px`, height: `${PAGE_HEIGHT}px`, transform: `scale(${scale})` }" :title="t('reports.brand.preview')" />
        </div>
      </div>
    </div>
    <template #footer>
      <button class="btn" @click="open = false">{{ t('actions.cancel') }}</button>
      <button class="btn btn-primary" form="brand-form" :disabled="busy || !brand || !validColor || locked">{{ t('actions.save') }}</button>
    </template>
  </Modal>
</template>
