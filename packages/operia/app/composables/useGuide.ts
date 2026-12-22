// Guide et marché simulé, partagés par le tableau de bord et le panneau de
// l'orchestrateur : la prochaine action utile, et le temps qui avance en simulation.

import { tr } from '~/i18n'

export interface GuideStep {
  id: string
  params: Record<string, string | number>
  to?: string
  action?: { kind: 'task' | 'ask' | 'advance', id?: string, days?: number }
}
export interface Guide { next: GuideStep[], checklist: { id: string, done: boolean, to: string }[] }

export interface WorldEvent {
  kind: 'post' | 'page' | 'reply' | 'meeting' | 'refusal' | 'silence' | 'lead' | 'deal' | 'hesitation' | 'indicator'
  tone: 'good' | 'neutral' | 'bad'
  title: string
  detail: string
  to: string
}
export interface World {
  enabled: boolean
  demo: boolean
  day: number
  report: { days: number, at: string, events: WorldEvent[] } | null
  waiting: number
  nextIn: number | null
  simulated: number
}

const CONSENT_KEY = 'operia.simulation.accepted'

export function useWorld() {
  const { api, currentId, toast } = useApp()
  const { confirm } = useConfirm()
  const world = useState<World | null>('simulation.world', () => null)
  const advancing = useState<boolean>('simulation.advancing', () => false)

  async function load() {
    if (!currentId.value) return
    try {
      world.value = await api<World>('/simulation', { silent: true })
    }
    catch { /* facultatif */ }
  }

  /** Avance le temps ; la première fois, explique ce qui va se passer. */
  async function advance(days: number): Promise<boolean> {
    if (advancing.value) return false
    let known = true
    try {
      known = localStorage.getItem(CONSENT_KEY) === '1'
    }
    catch { /* stockage indisponible */ }
    if (!known && !world.value?.demo) {
      if (!(await confirm({ title: tr('world.confirm.title'), text: tr('world.confirm.text'), label: tr('world.confirm.label') }))) return false
    }
    try {
      localStorage.setItem(CONSENT_KEY, '1')
    }
    catch { /* stockage indisponible */ }
    advancing.value = true
    try {
      world.value = await api<World>('/simulation/advance', { method: 'POST', body: { days } })
      return true
    }
    catch {
      return false
    }
    finally {
      advancing.value = false
    }
  }

  async function clear() {
    if (!(await confirm({ title: tr('world.clear.title'), text: tr('world.clear.text'), label: tr('world.clear.label'), danger: true }))) return
    await api('/simulation', { method: 'DELETE' })
    toast(tr('world.clear.done'), 'success')
    await load()
  }

  return { world, advancing, load, advance, clear }
}

export function useGuide() {
  const { api, currentId, toast } = useApp()
  const { advance } = useWorld()
  const guide = useState<Guide | null>('guide', () => null)
  const running = ref('')

  async function load() {
    if (!currentId.value) {
      guide.value = null
      return
    }
    try {
      guide.value = await api<Guide>('/guide', { silent: true })
    }
    catch { /* facultatif */ }
  }

  /** Exécute l'action d'une étape, ou ouvre la page où elle se fait. */
  async function run(step: GuideStep) {
    if (running.value) return
    running.value = step.id
    try {
      if (step.action?.kind === 'task') {
        await api(`/tasks/${step.action.id}/run`, { method: 'POST' })
        toast(tr('guide.taskStarted', { title: step.params.title }), 'success')
        await load()
      }
      else if (step.action?.kind === 'advance') {
        if (await advance(step.action.days ?? 7)) await load()
      }
      else if (step.action?.kind === 'ask') {
        await navigateTo({ path: '/chat', query: { ask: tr(`guide.steps.${step.id}.ask`), send: '1' } })
      }
      else if (step.to) {
        await navigateTo(step.to)
      }
    }
    catch { /* l'erreur est déjà affichée */ }
    finally {
      running.value = ''
    }
  }

  return { guide, running, load, run }
}
