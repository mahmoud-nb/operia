<script setup lang="ts">
import { BarChart3, Copy, KeyRound, Plug, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'

// Catalogue centralisé de connecteurs. MCP est le standard d'intégration :
// un connecteur = un serveur MCP ajouté explicitement par l'utilisateur.
const { api, toast } = useApp()
const { t } = useI18n()
const { confirm } = useConfirm()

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
const token = ref('')
/** Commande à coller dans un terminal ; à l'écran, le jeton reste masqué. */
const mcpCommand = (value: string) => `claude mcp add --transport http operia ${window.location.origin}/mcp --header "Authorization: Bearer ${value}"`

async function renewToken() {
  if (!await confirm({ title: t('connectors.newTokenTitle'), text: t('connectors.newTokenText'), label: t('connectors.newToken'), danger: true })) return
  token.value = (await api('/access/mcp-token', { method: 'POST' })).mcpToken
  toast(t('connectors.newTokenDone'), 'success')
}

async function load() {
  ;[connectors.value, { mcpToken: token.value }] = await Promise.all([api('/connectors'), api('/access')])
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
    toast(t('connectors.saved'), 'success')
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
    toast(t('connectors.tested', { n: result.tools.length }), 'success')
    await load()
  }
  finally {
    busy.value = false
  }
}

async function create() {
  await api('/connectors', { method: 'POST', body: creating.value })
  creating.value = null
  toast(t('connectors.added'), 'success')
  await load()
}

async function remove() {
  if (!(await confirm({ title: t('confirms.connector.title', { name: selected.value.name }), text: t('confirms.connector.text'), label: t('confirms.connector.label'), danger: true }))) return
  await api(`/connectors/${selected.value.slug}`, { method: 'DELETE' })
  selected.value = null
  await load()
}

// Lecture automatique des résultats (publications, emails, indicateurs) par ce connecteur.
async function setCollect(allowed: boolean) {
  await api('/results/collect', { method: 'PUT', body: { connector: selected.value.slug, allowed } })
  toast(allowed ? t('collect.connectorOn') : t('collect.connectorOff'), 'success')
  await load()
}

const readTools = (connector: any) => (connector.tools ?? []).filter((tool: any) => tool.level === 'read').length

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast(t('actions.copied'), 'success')
}

onMounted(load)
</script>

<template>
  <div>
    <PageHeader :title="t('nav.connectors')" :subtitle="t('connectors.subtitle')">
      <button class="btn btn-primary" @click="creating = { name: '', category: 'Custom', transport: 'http', url: '', command: '', args: '' }"><Plus class="size-4" /> {{ t('connectors.addMcp') }}</button>
    </PageHeader>

    <div class="card mb-6 p-4">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><Plug class="size-4 text-brand-500" /> {{ t('connectors.claudeTitle') }}</h2>
      <p class="muted mt-1 text-sm">{{ t('connectors.claudeText') }}</p>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <code class="min-w-0 break-all rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ mcpCommand(`${token.slice(0, 11)}…`) }}</code>
        <button class="btn !py-1 text-xs" @click="copy(mcpCommand(token))"><Copy class="size-3.5" /> {{ t('actions.copy') }}</button>
        <button class="btn !py-1 text-xs" @click="renewToken"><KeyRound class="size-3.5" /> {{ t('connectors.newToken') }}</button>
      </div>
      <p class="muted mt-2 text-xs">{{ t('connectors.claudeToken') }}</p>
      <p class="muted mt-1 text-xs">{{ t('connectors.claudeTools') }}</p>
    </div>

    <section v-for="[category, list] in groups" :key="category" class="mb-5">
      <h2 class="mb-2 text-sm font-semibold">{{ connectorCategoryLabel(category) }}</h2>
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <button v-for="connector in list" :key="connector.slug" class="card flex flex-col p-4 text-start transition hover:border-brand-400" @click="open(connector)">
          <div class="flex items-center gap-3">
            <ConnectorIcon :slug="connector.slug" :name="connector.name" />
            <p class="min-w-0 flex-1 text-sm font-semibold" dir="auto">{{ connector.name }}</p>
            <StatusBadge v-if="connector.enabled" :label="connector.status === 'error' ? t('status.error') : t('status.enabled')" :tone="connector.status === 'error' ? 'red' : 'green'" />
            <StatusBadge v-else :label="t('status.inactive')" tone="gray" />
          </div>
          <p class="muted mt-2 line-clamp-2 text-sm">{{ connector.description }}</p>
          <p class="muted mt-2 text-xs">{{ t(`connectorKinds.${connector.kind}`) }}<template v-if="connector.tools?.length"> · {{ t('agent.toolCount', { n: connector.tools.length }) }}</template></p>
          <p v-if="connector.enabled && connector.collect && readTools(connector)" class="mt-1 flex items-center gap-1 text-xs text-brand-600 dark:text-brand-300"><BarChart3 class="size-3" /> {{ t('collect.readsResults') }}</p>
        </button>
      </div>
    </section>

    <Modal :open="Boolean(selected)" size="lg" :title="selected?.name" @close="selected = null">
      <template v-if="selected" #title>
        <span class="flex items-center gap-2.5"><ConnectorIcon :slug="selected.slug" :name="selected.name" size="sm" /> <span class="truncate">{{ selected.name }}</span></span>
      </template>
      <div v-if="selected" class="space-y-4">
        <p class="text-sm">{{ selected.description }}</p>
        <p v-if="selected.error" class="rounded-lg bg-red-500/10 p-3 text-sm text-red-600">{{ selected.error }}</p>

        <template v-if="selected.kind === 'native' && selected.secretLabel">
          <div>
            <label class="label" for="connector-secret">{{ selected.secretLabel }}<span v-if="selected.hasSecret"> — {{ t('connectors.savedValue', { preview: selected.secretPreview }) }}</span></label>
            <input id="connector-secret" v-model="form.secret" type="password" class="input" dir="ltr" autocomplete="off" :placeholder="selected.hasSecret ? t('connectors.keepKey') : t('connectors.pasteKey')">
            <a v-if="selected.docs" :href="selected.docs" target="_blank" rel="noopener" class="mt-1 inline-block text-xs text-brand-500 underline">{{ t('connectors.getKey') }}</a>
          </div>
        </template>

        <template v-else-if="selected.kind === 'mcp'">
          <div class="grid gap-3 sm:grid-cols-3">
            <div>
              <label class="label" for="connector-transport">{{ t('connectors.transport') }}</label>
              <select id="connector-transport" v-model="form.transport" class="input"><option value="http">{{ t('connectors.http') }}</option><option value="stdio">{{ t('connectors.stdio') }}</option></select>
            </div>
            <div v-if="form.transport === 'http'" class="sm:col-span-2"><label class="label" for="connector-url">{{ t('connectors.url') }}</label><input id="connector-url" v-model="form.url" class="input" dir="ltr" placeholder="https://…/mcp"></div>
            <template v-else>
              <div><label class="label" for="connector-command">{{ t('connectors.command') }}</label><input id="connector-command" v-model="form.command" class="input" dir="ltr" placeholder="npx"></div>
              <div><label class="label" for="connector-args">{{ t('connectors.args') }}</label><input id="connector-args" v-model="form.args" class="input" dir="ltr" placeholder="-y package-name"></div>
            </template>
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
            <div><label class="label" for="connector-secret-key">{{ form.transport === 'http' ? t('connectors.authHeader') : t('connectors.envVar') }}</label><input id="connector-secret-key" v-model="form.secretKey" class="input" dir="ltr" :placeholder="form.transport === 'http' ? 'Authorization' : 'API_TOKEN'"></div>
            <div class="sm:col-span-2"><label class="label" for="connector-secret-value">{{ t('connectors.value') }}<span v-if="selected.hasSecret"> — {{ t('connectors.stored') }}</span></label><input id="connector-secret-value" v-model="form.secret" type="password" class="input" dir="ltr" autocomplete="off" :placeholder="form.transport === 'http' ? 'Bearer …' : 'token'"></div>
          </div>
          <p class="muted text-xs">{{ t('connectors.localWarning') }}</p>

          <div v-if="form.tools.length">
            <p class="label">{{ t('connectors.toolsLevel') }}</p>
            <div class="max-h-64 overflow-y-auto rounded-lg border" style="border-color: var(--border)">
              <div v-for="tool in form.tools" :key="tool.name" class="flex items-center gap-3 px-3 py-2 not-first:row-sep">
                <div class="min-w-0 flex-1">
                  <p class="font-mono text-xs font-medium">{{ tool.name }}</p>
                  <p class="muted truncate text-xs">{{ tool.description }}</p>
                </div>
                <select v-model="tool.level" class="input !w-52 !py-1 text-xs" :aria-label="t('connectors.levelOf', { tool: tool.name })">
                  <option value="read">{{ t('connectors.levelRead') }}</option>
                  <option value="execute">{{ t('connectors.levelExecute') }}</option>
                </select>
              </div>
            </div>
            <p class="muted mt-1 text-xs">{{ t('connectors.assignHint') }}</p>
          </div>

          <div class="rounded-lg p-3" style="background: var(--surface-2)">
            <label class="flex items-start gap-2 text-sm">
              <input type="checkbox" class="mt-0.5" :checked="selected.collect" @change="setCollect(($event.target as HTMLInputElement).checked)">
              <span>
                <span class="font-medium">{{ t('collect.connectorLabel') }}</span>
                <span class="muted block text-xs">{{ readTools(selected) ? t('collect.connectorHint', { n: readTools(selected) }) : t('collect.connectorNoRead') }}</span>
              </span>
            </label>
          </div>
        </template>

        <p v-else-if="selected.kind === 'manual'" class="rounded-lg p-3 text-sm" style="background: var(--surface-2)">{{ t('connectors.manualText') }}</p>
      </div>
      <template #footer>
        <button v-if="selected && !selected.builtin" class="btn btn-ghost me-auto text-red-500" @click="remove"><Trash2 class="size-4" /> {{ t('actions.delete') }}</button>
        <button v-if="selected?.kind === 'mcp'" class="btn" :disabled="busy" @click="test"><RefreshCw class="size-4" /> {{ t('connectors.test') }}</button>
        <button v-if="selected?.kind !== 'manual'" class="btn" :disabled="busy" @click="save(!selected.enabled)">{{ selected?.enabled ? t('actions.disable') : t('actions.enable') }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="save()">{{ t('actions.save') }}</button>
      </template>
    </Modal>

    <Modal :open="Boolean(creating)" size="md" :title="t('connectors.addMcp')" @close="creating = null">
      <div v-if="creating" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label" for="new-connector-name">{{ t('agents.fields.name') }}</label><input id="new-connector-name" v-model="creating.name" class="input" :placeholder="t('connectors.namePlaceholder')"></div>
          <div><label class="label" for="new-connector-category">{{ t('connectors.category') }}</label><input id="new-connector-category" v-model="creating.category" class="input"></div>
        </div>
        <div>
          <label class="label" for="new-connector-transport">{{ t('connectors.transport') }}</label>
          <select id="new-connector-transport" v-model="creating.transport" class="input"><option value="http">{{ t('connectors.http') }}</option><option value="stdio">{{ t('connectors.stdio') }}</option></select>
        </div>
        <div v-if="creating.transport === 'http'"><label class="label" for="new-connector-url">{{ t('connectors.url') }}</label><input id="new-connector-url" v-model="creating.url" class="input" dir="ltr" placeholder="https://…/mcp"></div>
        <div v-else class="grid grid-cols-2 gap-3">
          <div><label class="label" for="new-connector-command">{{ t('connectors.command') }}</label><input id="new-connector-command" v-model="creating.command" class="input" dir="ltr" placeholder="npx"></div>
          <div><label class="label" for="new-connector-args">{{ t('connectors.args') }}</label><input id="new-connector-args" v-model="creating.args" class="input" dir="ltr"></div>
        </div>
      </div>
      <template #footer>
        <button class="btn" @click="creating = null">{{ t('actions.cancel') }}</button>
        <button class="btn btn-primary" :disabled="!creating?.name.trim()" @click="create">{{ t('actions.add') }}</button>
      </template>
    </Modal>
  </div>
</template>
