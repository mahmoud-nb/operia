<script setup lang="ts">
import { Check, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'

// Réglages : fournisseurs LLM et clés API, routage des modèles par niveau,
// identité du business, préférences.
const { api, currentId, business, refresh, toast, state } = useApp()

const tab = ref('models')
const data = ref<any>({ providers: [], routing: {}, tiers: {}, tierOrder: [] })
const selected = ref<any>(null)
const form = ref<any>({})
const identity = ref<any>(null)
const settings = ref<any>(null)
const busy = ref(false)
const confirmDelete = ref('')

const tabs = [
  { id: 'models', label: 'Modèles & clés API' },
  { id: 'business', label: 'Business' },
  { id: 'workspace', label: 'Espace de travail' },
]
const ready = (p: any) => p.enabled && (p.hasKey || p.keyless)
const options = computed(() => data.value.providers.filter(ready).flatMap((p: any) => p.models.map((m: any) => ({ value: `${p.id}:${m.id}`, label: `${p.name} — ${m.label}`, tier: m.tier }))))
const FIELDS = [
  ['name', 'Nom'], ['brand', 'Marque'], ['tagline', 'Slogan'], ['website', 'Site web'], ['country', 'Pays'], ['language', 'Langue de travail (fr, en…)'],
] as const
const LONG = [['activity', 'Activité'], ['mission', 'Mission'], ['vision', 'Vision'], ['values', 'Valeurs']] as const

async function load() {
  data.value = await api('/providers')
  settings.value = await api('/settings')
  if (currentId.value) identity.value = await api('/business')
  if (selected.value) open(data.value.providers.find((p: any) => p.id === selected.value.id))
}

function open(provider: any) {
  selected.value = provider
  form.value = { apiKey: '', baseUrl: provider.baseUrl, models: JSON.parse(JSON.stringify(provider.models)) }
}

async function save(patch: Record<string, any> = {}) {
  busy.value = true
  try {
    const body: any = { baseUrl: form.value.baseUrl, models: form.value.models, ...patch }
    if (form.value.apiKey.trim()) {
      body.apiKey = form.value.apiKey.trim()
      body.enabled = true
    }
    await api(`/providers/${selected.value.id}`, { method: 'PATCH', body })
    await Promise.all([load(), refresh()])
    toast('Fournisseur enregistré.', 'success')
  }
  finally {
    busy.value = false
  }
}

async function test() {
  await save(selected.value.keyless ? { enabled: true } : {})
  busy.value = true
  try {
    const result = await api(`/providers/${selected.value.id}/test`, { method: 'POST' })
    toast(result.ok ? `${result.message} ${result.models} modèle(s) disponible(s).` : result.message, result.ok ? 'success' : 'error')
    await Promise.all([load(), refresh()])
  }
  finally {
    busy.value = false
  }
}

async function removeKey() {
  await api(`/providers/${selected.value.id}`, { method: 'PATCH', body: { apiKey: '', enabled: false } })
  await Promise.all([load(), refresh()])
}

async function setRoute(tier: string, value: string) {
  data.value.routing = await api('/routing', { method: 'PUT', body: { ...data.value.routing, [tier]: value } })
  toast('Routage mis à jour.', 'success')
}

async function saveIdentity() {
  await api('/business', { method: 'PATCH', body: identity.value })
  await refresh()
  toast('Identité enregistrée.', 'success')
}

async function deleteBusiness() {
  await api('/business', { method: 'DELETE', query: { confirm: confirmDelete.value } })
  confirmDelete.value = ''
  await refresh()
  toast('Business supprimé. Sa mémoire Markdown a été archivée dans le workspace.', 'success')
  navigateTo(state.value?.businesses.length ? '/' : '/onboarding')
}

onMounted(load)
watch(currentId, load)
</script>

<template>
  <div>
    <PageHeader title="Réglages" subtitle="Activez vos fournisseurs de modèles, gérez les clés API et choisissez quel modèle sert chaque niveau d'agent." />
    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'models'">
      <section class="card mb-6 p-4">
        <h2 class="text-sm font-semibold">Routage des modèles</h2>
        <p class="muted mb-3 text-sm">Chaque agent demande un niveau, pas un modèle. Vous décidez ici quel modèle sert chaque niveau ; sur « Automatique », Operia prend le meilleur modèle disponible parmi vos fournisseurs actifs.</p>
        <div class="grid gap-3 md:grid-cols-3">
          <div v-for="tier in data.tierOrder" :key="tier" class="rounded-lg p-3" style="background: var(--surface-2)">
            <p class="text-sm font-semibold">{{ data.tiers[tier]?.label }}</p>
            <p class="muted mb-2 text-xs">{{ data.tiers[tier]?.use }}</p>
            <select class="input" :value="data.routing[tier] ?? ''" @change="setRoute(tier, ($event.target as HTMLSelectElement).value)">
              <option value="">Automatique</option>
              <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}{{ option.tier === tier ? ' ★' : '' }}</option>
            </select>
          </div>
        </div>
        <p class="muted mt-2 text-xs">★ modèle conseillé pour ce niveau. Le modèle retenu pour chaque agent, et la raison, sont visibles sur sa fiche.</p>
      </section>

      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="provider in data.providers" :key="provider.id" class="card p-4 text-left transition hover:border-brand-400" @click="open(provider)">
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-semibold">{{ provider.name }}</p>
            <StatusBadge v-if="ready(provider)" label="Actif" tone="green" />
            <StatusBadge v-else-if="provider.hasKey" label="Clé présente, inactif" tone="amber" />
            <StatusBadge v-else label="Non configuré" tone="gray" />
          </div>
          <p class="muted mt-1 line-clamp-2 text-xs">{{ provider.note }}</p>
          <p class="muted mt-2 text-xs">{{ provider.models.length }} modèle(s)<template v-if="provider.keyPreview"> · clé {{ provider.keyPreview }}</template></p>
        </button>
      </div>
    </template>

    <template v-else-if="tab === 'business'">
      <div v-if="identity" class="card max-w-3xl space-y-3 p-5">
        <h2 class="text-sm font-semibold">Identité de {{ business?.name }}</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          <div v-for="[key, label] in FIELDS" :key="key"><label class="label">{{ label }}</label><input v-model="identity[key]" class="input"></div>
        </div>
        <div v-for="[key, label] in LONG" :key="key"><label class="label">{{ label }}</label><textarea v-model="identity[key]" class="input" rows="2" /></div>
        <div class="flex justify-end"><button class="btn btn-primary" @click="saveIdentity">Enregistrer</button></div>
      </div>
      <div v-if="identity" class="card mt-5 max-w-3xl border-red-500/40 p-5">
        <h2 class="text-sm font-semibold text-red-600 dark:text-red-400">Supprimer ce business</h2>
        <p class="muted mt-1 text-sm">Supprime ses agents, tâches, missions et son journal. Les fichiers de mémoire et les livrables sont archivés dans le workspace, pas effacés. Pour confirmer, saisissez le code <code>{{ identity.code }}</code>.</p>
        <label class="label mt-3" for="confirm-delete">Code du business à supprimer</label>
        <div class="flex gap-2">
          <input id="confirm-delete" v-model="confirmDelete" class="input max-w-xs">
          <button class="btn btn-danger" :disabled="confirmDelete !== identity.code" @click="deleteBusiness"><Trash2 class="size-4" /> Supprimer</button>
        </div>
      </div>
    </template>

    <template v-else>
      <div v-if="settings" class="card max-w-3xl space-y-3 p-5 text-sm">
        <p><span class="muted">Version :</span> {{ settings.workspace.version }}</p>
        <p><span class="muted">Dossier du workspace :</span> <code class="break-all">{{ settings.workspace.home }}</code></p>
        <ul class="muted list-disc space-y-1 pl-5">
          <li><code>data/operia.db</code> — base SQLite (business, agents, tâches, journal).</li>
          <li><code>businesses/&lt;code&gt;/memory/*.md</code> — la mémoire métier, en Markdown : lisible, modifiable, versionnable avec git.</li>
          <li><code>businesses/&lt;code&gt;/outputs/</code> — les livrables produits par les agents.</li>
          <li><code>data/.secret</code> — clé de chiffrement des clés API. À sauvegarder avec la base, à ne jamais partager.</li>
        </ul>
        <p class="muted">Le serveur n'écoute que sur cette machine et refuse les requêtes venant d'un autre hôte.</p>
      </div>
    </template>

    <Modal :open="Boolean(selected)" size="xl" :title="selected?.name" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <p class="muted text-sm">{{ selected.note }}</p>

        <div v-if="selected.kind !== 'simulation'" class="grid gap-3 sm:grid-cols-2">
          <div v-if="!selected.keyless || selected.id === 'custom'">
            <label class="label">Clé API<span v-if="selected.keyPreview"> — actuelle : {{ selected.keyPreview }}</span></label>
            <input v-model="form.apiKey" type="password" class="input" autocomplete="off" :placeholder="selected.hasKey ? 'Laisser vide pour conserver la clé actuelle' : 'Collez votre clé API'">
            <p class="muted mt-1 text-xs">Chiffrée sur votre machine, jamais renvoyée à l'interface.<template v-if="selected.envKey"> Variable d'environnement reconnue : <code>{{ selected.envKey }}</code>.</template></p>
          </div>
          <div v-if="selected.kind === 'openai-compat'">
            <label class="label">Adresse de l'API</label>
            <input v-model="form.baseUrl" class="input" placeholder="https://…/v1">
          </div>
        </div>

        <div>
          <div class="mb-1 flex items-center justify-between">
            <p class="label !mb-0">Modèles — niveau et tarif ($ par million de tokens)</p>
            <button v-if="selected.kind === 'openai-compat'" class="btn !py-1 text-xs" @click="form.models.push({ id: '', label: '', tier: 'balanced', in: null, out: null })"><Plus class="size-3.5" /> Ajouter</button>
          </div>
          <p v-if="!form.models.length" class="muted rounded-lg border border-dashed p-3 text-sm" style="border-color: var(--border)">Aucun modèle. Enregistrez la clé puis cliquez sur « Tester » : les modèles du fournisseur seront découverts automatiquement.</p>
          <div v-else class="max-h-72 overflow-y-auto rounded-lg border" style="border-color: var(--border)">
            <div class="muted sticky top-0 z-10 flex flex-wrap items-center gap-2 px-3 py-1.5 text-[11px] font-medium" style="background: var(--surface-2)">
              <span class="w-56">Identifiant du modèle</span>
              <span class="w-36">Niveau</span>
              <span class="w-24">Tarif entrée ($)</span>
              <span class="w-24">Tarif sortie ($)</span>
            </div>
            <div v-for="(model, index) in form.models" :key="index" class="row-sep flex flex-wrap items-center gap-2 px-3 py-2">
              <input v-model="model.id" class="input !w-56 !py-1 font-mono text-xs" :aria-label="`Identifiant du modèle ${Number(index) + 1}`" :readonly="selected.kind !== 'openai-compat'" @change="model.label ||= model.id">
              <select v-model="model.tier" class="input !w-36 !py-1 text-xs" :aria-label="`Niveau de ${model.id}`">
                <option v-for="tier in data.tierOrder" :key="tier" :value="tier">{{ data.tiers[tier]?.label }}</option>
              </select>
              <input v-model.number="model.in" type="number" step="0.01" min="0" class="input !w-24 !py-1 text-xs" :aria-label="`Tarif en entrée de ${model.id}`">
              <input v-model.number="model.out" type="number" step="0.01" min="0" class="input !w-24 !py-1 text-xs" :aria-label="`Tarif en sortie de ${model.id}`">
              <button v-if="selected.kind === 'openai-compat'" class="btn btn-ghost ml-auto !p-1" aria-label="Retirer" @click="form.models.splice(index, 1)"><Trash2 class="size-3.5" /></button>
            </div>
          </div>
          <p v-if="selected.kind === 'openai-compat' && form.models.length" class="muted mt-1 text-xs">Le niveau proposé à la découverte est une estimation d'après le nom du modèle : vérifiez-le. Les tarifs alimentent le suivi des coûts.</p>
        </div>
      </div>
      <template #footer>
        <button v-if="selected?.keyPreview && !selected.keyPreview.startsWith('variable')" class="btn btn-ghost mr-auto text-red-500" @click="removeKey">Retirer la clé</button>
        <button v-if="selected?.kind !== 'simulation'" class="btn" :disabled="busy" @click="test"><RefreshCw class="size-4" /> Tester et découvrir les modèles</button>
        <button class="btn" :disabled="busy" @click="save({ enabled: !selected.enabled })">{{ selected?.enabled ? 'Désactiver' : 'Activer' }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="save()"><Check class="size-4" /> Enregistrer</button>
      </template>
    </Modal>
  </div>
</template>
