// Assistance de l'orchestrateur dans toute l'interface : ce qui est en cours
// (agents, missions), ce qui attend l'utilisateur (avec les avis préparés), et
// l'état des panneaux (palette de commandes, panneau de l'orchestrateur).

export interface LiveRun {
  id: string
  agent: string
  agentName: string
  purpose: string
  title: string
  startedAt: string
  missionId?: string | null
  /** Dernier outil appelé (recherche web, lecture de la mémoire…). */
  tool?: string
}

export interface LiveMission {
  id: string
  title: string
  status: string
  conversationId: string | null
  done: number
  total: number
  current: { title: string, agentName: string } | null
}

export interface Advice {
  status: 'pending' | 'ready' | 'failed'
  verdict: string
  summary: string
  points: { kind: 'ok' | 'warn' | 'tip', text: string }[]
  suggestion: string
  sources: { title: string, url: string }[]
  error: string
  runId: string | null
  updatedAt: string
}

export interface InboxItem {
  kind: 'approval' | 'mission' | 'question' | 'outcome' | 'todo'
  id: string
  title: string
  detail: string
  type?: string
  agent?: string
  topic?: string
  steps?: number
  failed?: boolean
  conversationId?: string | null
  at: string
  advice: Advice | null
  /** Validations : réponses des clients. */
  reviews?: Review[]
}

export interface Inbox {
  items: InboxItem[]
  /** Nombre d'éléments par nature ; leur somme est `total` (la liste, elle, est limitée). */
  counts: Record<InboxItem['kind'], number>
  /** À regarder quand on veut : ne compte pas dans « À faire ». */
  available: { advice: number, tasks: number }
  total: number
  auto: boolean
}

export type PanelTab = 'inbox' | 'guide' | 'chat'

export function useActivity() {
  const runs = useState<LiveRun[]>('activity.runs', () => [])
  const missions = useState<LiveMission[]>('activity.missions', () => [])
  const busy = computed(() => runs.value.length > 0 || missions.value.length > 0)
  /** Exécutions affichées seules : hors mission, ou correction d'un contenu (sa mission est déjà terminée). */
  const loose = computed(() => runs.value.filter(run => !run.missionId || run.purpose === 'approval.revise'))
  /** Nombre d'éléments en cours : exécutions seules + missions. */
  const count = computed(() => loose.value.length + missions.value.length)
  return { runs, missions, loose, busy, count }
}

export function useInbox() {
  const inbox = useState<Inbox | null>('inbox', () => null)
  const { api, currentId } = useApp()
  async function reload() {
    if (!currentId.value) {
      inbox.value = null
      return
    }
    try {
      inbox.value = await api('/inbox', { silent: true })
    }
    catch { /* facultatif */ }
  }
  return { inbox, reload }
}

export function useOrchestratorPanel() {
  const panel = useState<{ open: boolean, tab: PanelTab, ask: string }>('ui.orchestrator', () => ({ open: false, tab: 'inbox', ask: '' }))
  const palette = useState<boolean>('ui.palette', () => false)
  function openPanel(tab: PanelTab = 'inbox', ask = '') {
    panel.value = { open: true, tab, ask }
  }
  function closePanel() {
    panel.value = { ...panel.value, open: false, ask: '' }
  }
  return { panel, palette, openPanel, closePanel }
}

/** Lien vers l'endroit où l'on agit sur un élément en attente. */
export function inboxLink(item: InboxItem): string {
  switch (item.kind) {
    // Point de validation d'une mission : on décide sur la carte de mission, dans la conversation.
    case 'approval': return item.type === 'checkpoint' && item.conversationId ? `/chat?c=${item.conversationId}` : `/approvals?open=${item.id}`
    case 'todo': return `/approvals?tab=todo&open=${item.id}`
    case 'question': return `/memory?tab=questions&q=${item.id}`
    case 'mission': return item.conversationId ? `/chat?c=${item.conversationId}` : '/chat'
    case 'outcome': return '/approvals?tab=results'
  }
}

/**
 * Suivi en direct, à appeler une seule fois (mise en page) : activité des agents
 * et éléments en attente, tenus à jour par les événements du serveur.
 */
export function trackAssist() {
  const { api, currentId } = useApp()
  const { runs, missions, busy } = useActivity()
  const { reload: reloadInbox } = useInbox()
  let timer: ReturnType<typeof setTimeout> | null = null
  let safety: ReturnType<typeof setInterval> | null = null

  async function loadActivity() {
    if (!currentId.value) {
      runs.value = []
      missions.value = []
      return
    }
    try {
      const data = await api<{ runs: LiveRun[], missions: LiveMission[] }>('/activity/live', { silent: true })
      const known = new Map(runs.value.map(run => [run.id, run]))
      runs.value = data.runs.map(run => ({ ...run, title: run.title || known.get(run.id)?.title || '', tool: known.get(run.id)?.tool }))
      missions.value = data.missions
    }
    catch { /* facultatif */ }
  }
  async function loadAgentNames() {
    if (!currentId.value) return
    try {
      const { agents, skills } = await api<{ agents: { slug: string, name: string }[], skills: { slug: string, name: string }[] }>('/agents', { silent: true })
      for (const agent of agents) agentNames[agent.slug] = agent.name
      for (const skill of skills) skillNames[skill.slug] = skill.name
    }
    catch { /* facultatif */ }
  }
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(loadActivity, 300)
  }

  onMounted(() => {
    loadActivity()
    reloadInbox()
    loadAgentNames()
  })
  watch(currentId, () => {
    runs.value = []
    missions.value = []
    loadActivity()
    reloadInbox()
    loadAgentNames()
  })
  useLive(['agent.', 'agents.'], loadAgentNames, 800)
  // Filet de sécurité si un événement a été manqué (reconnexion) : on revérifie tant que ça travaille.
  watch(busy, (value) => {
    if (safety) clearInterval(safety)
    safety = value ? setInterval(loadActivity, 20_000) : null
  })
  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer)
    if (safety) clearInterval(safety)
  })

  useLiveRaw((event) => {
    if (event.businessId && event.businessId !== currentId.value) return
    const p = event.payload
    if (event.type === 'run.started' && !runs.value.some(run => run.id === p.id)) {
      runs.value = [...runs.value, { id: p.id, agent: p.agent, agentName: p.agentName, purpose: p.purpose, title: p.title ?? '', startedAt: event.at, missionId: p.missionId ?? null }]
    }
    else if (event.type === 'run.tool') {
      runs.value = runs.value.map(run => (run.id === p.runId ? { ...run, tool: toolLabel(p.tool, p.label) } : run))
    }
    else if (event.type === 'run.finished') {
      runs.value = runs.value.filter(run => run.id !== p.id)
    }
    if (event.type.startsWith('mission.') || event.type.startsWith('task.') || event.type === 'run.finished') schedule()
  })
  useLive(['approval.', 'review.', 'question.', 'mission.', 'outcome.', 'advice.', 'simulation.', 'insights.', 'insight.', 'task.', 'roadmap.', 'business.'], reloadInbox, 400)
}
