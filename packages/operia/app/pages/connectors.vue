<script setup lang="ts">
import { Copy, Plug, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'

// Catalogue centralisé de connecteurs. MCP est le standard d'intégration :
// un connecteur = un serveur MCP ajouté explicitement par l'utilisateur.
const { api, toast } = useApp()

const connectors = ref<any[]>([])
const selected = ref<any>(null)
const form = ref<any>({})
const creating = ref<any>(null)
const busy = ref(false)

const groups = computed(() => {
  const map = new Map<string, any[]>()
  for (const connector of connectors.value) map.set(connector.category, [...(map.get(connector.category) ?? []), connector])
  return [...map.entries()]
})
const KIND: Record<string, string> = { native: 'Intégré', mcp: 'Serveur MCP', manual: 'Manuel' }
const mcpUrl = computed(() => `${window.location.origin}/mcp`)

async function load() {
  connectors.value = await api('/connectors')
  if (selected.value) open(connectors.value.find(c => c.slug === selected.value.slug))
}

function open(connector: any) {
  if (!connector) return (selected.value = null)
  selected.value = connector
  form.value = {
    transport: connector.config?.transport ?? 'http',
    url: connector.config?.url ?? '',
    command: connector.config?.command ?? '',
    args: (connector.config?.args ?? []).join(' '),
    secret: '',
    secretKey: connector.config?.transport === 'stdio' ? '' : 'Authorization',
    tools: JSON.parse(JSON.stringify(connector.tools ?? [])),
  }
}

async function save(enable?: boolean) {
  busy.value = true
  try {
    const connector = selected.value
    const body: any = {}
    if (enable !== undefined) body.enabled = enable
    if (connector.kind === 'mcp') {
      body.config = form.value.transport === 'http'
        ? { transport: 'http', url: form.value.url.trim() }
        : { transport: 'stdio', command: form.value.command.trim(), args: form.value.args.split(/\s+/).filter(Boolean) }
      body.tools = form.value.tools
      if (form.value.secret.trim() && form.value.secretKey.trim()) body.secret = { [form.value.secretKey.trim()]: form.value.secret.trim() }
    }
    else if (form.value.secret.trim()) {
      body.secret = form.value.secret.trim()
    }
    await api(`/connectors/${connector.slug}`, { method: 'PATCH', body })
    toast('Connecteur enregistré.', 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}

async function test() {
  busy.value = true
  try {
    await save()
    const result = await api(`/connectors/${selected.value.slug}/refresh`, { method: 'POST' })
    toast(`Connexion réussie : ${result.tools.length} outil(s) découvert(s).`, 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}

async function create() {
  await api('/connectors', { method: 'POST', body: creating.value })
  creating.value = null
  toast('Connecteur ajouté : configurez-le puis testez la connexion.', 'success')
  await load()
}

async function remove() {
  await api(`/connectors/${selected.value.slug}`, { method: 'DELETE' })
  selected.value = null
  await load()
}

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast('Copié.', 'success')
}

onMounted(load)
</script>

<template>
  <div>
    <PageHeader title="Connecteurs" subtitle="Les services auxquels vos agents peuvent accéder. Chaque outil d'un connecteur a un niveau : en lecture il est utilisable directement, sinon l'action est préparée puis soumise à votre validation.">
      <button class="btn btn-primary" @click="creating = { name: '', category: 'Personnalisé', transport: 'http', url: '', command: '', args: '' }"><Plus class="size-4" /> Ajouter un serveur MCP</button>
    </PageHeader>

    <div class="card mb-6 p-4">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><Plug class="size-4 text-brand-500" /> Brancher Operia sur Claude Code, Claude Desktop ou Cowork</h2>
      <p class="muted mt-1 text-sm">Operia est lui-même un serveur MCP : vos assistants peuvent lire la mémoire du business, suivre les tâches et soumettre des actions à validation.</p>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <code class="rounded-lg px-3 py-1.5 text-xs" style="background: var(--surface-2)">claude mcp add --transport http operia {{ mcpUrl }}</code>
        <button class="btn !py-1 text-xs" @click="copy(`claude mcp add --transport http operia ${mcpUrl}`)"><Copy class="size-3.5" /> Copier</button>
      </div>
      <p class="muted mt-2 text-xs">Outils exposés : get_business_brief, search_memory, read_memory, list_tasks, create_task, save_entity, list_approvals, submit_for_approval, record_decision. Operia doit être en cours d'exécution.</p>
    </div>

    <section v-for="[category, list] in groups" :key="category" class="mb-5">
      <h2 class="mb-2 text-sm font-semibold">{{ category }}</h2>
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="connector in list" :key="connector.slug" class="card p-4 text-left transition hover:border-brand-400" @click="open(connector)">
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-semibold">{{ connector.name }}</p>
            <StatusBadge v-if="connector.enabled" :label="connector.status === 'error' ? 'Erreur' : 'Actif'" :tone="connector.status === 'error' ? 'red' : 'green'" />
            <StatusBadge v-else label="Inactif" tone="gray" />
          </div>
          <p class="muted mt-1 line-clamp-2 text-sm">{{ connector.description }}</p>
          <p class="muted mt-2 text-xs">{{ KIND[connector.kind] }}<template v-if="connector.tools?.length"> · {{ connector.tools.length }} outil(s)</template></p>
        </button>
      </div>
    </section>

    <Modal :open="Boolean(selected)" size="lg" :title="selected?.name" @close="selected = null">
      <div v-if="selected" class="space-y-4">
        <p class="text-sm">{{ selected.description }}</p>
        <p v-if="selected.error" class="rounded-lg bg-red-500/10 p-3 text-sm text-red-600">{{ selected.error }}</p>

        <template v-if="selected.kind === 'native' && selected.secretLabel">
          <div>
            <label class="label">{{ selected.secretLabel }}<span v-if="selected.hasSecret"> — enregistrée ({{ selected.secretPreview }})</span></label>
            <input v-model="form.secret" type="password" class="input" autocomplete="off" :placeholder="selected.hasSecret ? 'Laisser vide pour conserver la clé actuelle' : 'Collez la clé'">
            <a v-if="selected.docs" :href="selected.docs" target="_blank" rel="noopener" class="mt-1 inline-block text-xs text-brand-500 underline">Obtenir une clé</a>
          </div>
        </template>

        <template v-else-if="selected.kind === 'mcp'">
          <div class="grid gap-3 sm:grid-cols-3">
            <div>
              <label class="label">Transport</label>
              <select v-model="form.transport" class="input"><option value="http">HTTP (distant)</option><option value="stdio">Commande locale (stdio)</option></select>
            </div>
            <div v-if="form.transport === 'http'" class="sm:col-span-2"><label class="label">Adresse du serveur MCP</label><input v-model="form.url" class="input" placeholder="https://…/mcp"></div>
            <template v-else>
              <div><label class="label">Commande</label><input v-model="form.command" class="input" placeholder="npx"></div>
              <div><label class="label">Arguments</label><input v-model="form.args" class="input" placeholder="-y nom-du-paquet"></div>
            </template>
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
            <div><label class="label">{{ form.transport === 'http' ? 'En-tête d’authentification' : 'Variable d’environnement' }}</label><input v-model="form.secretKey" class="input" :placeholder="form.transport === 'http' ? 'Authorization' : 'API_TOKEN'"></div>
            <div class="sm:col-span-2"><label class="label">Valeur<span v-if="selected.hasSecret"> — enregistrée</span></label><input v-model="form.secret" type="password" class="input" autocomplete="off" :placeholder="form.transport === 'http' ? 'Bearer …' : 'jeton'"></div>
          </div>
          <p class="muted text-xs">Une commande locale s'exécute sur votre machine avec vos droits : n'ajoutez que des serveurs MCP de confiance. Les serveurs distants qui exigent une connexion OAuth interactive ne sont pas encore pris en charge.</p>

          <div v-if="form.tools.length">
            <p class="label">Outils et niveau de gouvernance</p>
            <div class="max-h-64 overflow-y-auto rounded-lg border" style="border-color: var(--border)">
              <div v-for="tool in form.tools" :key="tool.name" class="flex items-center gap-3 px-3 py-2 not-first:row-sep">
                <div class="min-w-0 flex-1">
                  <p class="font-mono text-xs font-medium">{{ tool.name }}</p>
                  <p class="muted truncate text-xs">{{ tool.description }}</p>
                </div>
                <select v-model="tool.level" class="input !w-52 !py-1 text-xs">
                  <option value="read">Lecture — direct</option>
                  <option value="execute">Action — validation requise</option>
                </select>
              </div>
            </div>
            <p class="muted mt-1 text-xs">Attribuez ensuite ce connecteur aux agents concernés depuis leur fiche.</p>
          </div>
        </template>

        <p v-else-if="selected.kind === 'manual'" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">Mode par défaut : l'agent prépare le contenu, vous le validez, vous le publiez vous-même, puis vous le marquez comme réalisé dans Validations. Aucun accès à vos comptes n'est nécessaire.</p>
      </div>
      <template #footer>
        <button v-if="selected && !selected.builtin" class="btn btn-ghost mr-auto text-red-500" @click="remove"><Trash2 class="size-4" /> Supprimer</button>
        <button v-if="selected?.kind === 'mcp'" class="btn" :disabled="busy" @click="test"><RefreshCw class="size-4" /> Tester et lister les outils</button>
        <button v-if="selected?.kind !== 'manual'" class="btn" :disabled="busy" @click="save(!selected.enabled)">{{ selected?.enabled ? 'Désactiver' : 'Activer' }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="save()">Enregistrer</button>
      </template>
    </Modal>

    <Modal :open="Boolean(creating)" size="md" title="Ajouter un serveur MCP" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Nom</label><input v-model="creating.name" class="input" placeholder="Ex. : Mon CRM"></div>
          <div><label class="label">Catégorie</label><input v-model="creating.category" class="input"></div>
        </div>
        <div>
          <label class="label">Transport</label>
          <select v-model="creating.transport" class="input"><option value="http">HTTP (distant)</option><option value="stdio">Commande locale (stdio)</option></select>
        </div>
        <div v-if="creating.transport === 'http'"><label class="label">Adresse</label><input v-model="creating.url" class="input" placeholder="https://…/mcp"></div>
        <div v-else class="grid grid-cols-2 gap-3">
          <div><label class="label">Commande</label><input v-model="creating.command" class="input" placeholder="npx"></div>
          <div><label class="label">Arguments</label><input v-model="creating.args" class="input"></div>
        </div>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">Annuler</button>
        <button class="btn btn-primary" :disabled="!creating?.name.trim()" @click="create">Ajouter</button>
      </template>
    </Modal>
  </div>
</template>
