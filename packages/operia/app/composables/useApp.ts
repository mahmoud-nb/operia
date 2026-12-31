// État global de l'interface : business courant, appels API, langue, événements en direct.
import { applyLocale, currentLocale, isLocale, tr, type LocaleCode } from '~/i18n'
import type { LicenseSummary } from './useLicense'
import { setPerson, type Me } from './usePerson'

export interface BusinessRef {
  id: string
  code: string
  name: string
  status: string
  template: string
  activity: string
  language: string
}

interface AppState {
  brand: { name: string, slug: string, version: string, tagline: string }
  home: string
  simulation: boolean
  locale: string
  localeChosen: boolean
  businesses: BusinessRef[]
  /** La personne connectée ; en solo, elle peut tout et n'a pas de nom. */
  me: Me
  team: { active: boolean, people: { id: string, name: string, owner: boolean }[] }
  /** Ce que la licence permet, et son échéance s'il faut la rappeler. */
  license: LicenseSummary
  /** Nouvelle version disponible, ou mise à jour récente pas encore vue. */
  update?: { latest: string, updated: { from: string, to: string } | null }
}

export interface LiveEvent {
  id: string
  type: string
  businessId: string | null
  actor: string
  payload: Record<string, any>
  at: string
}

const STORAGE_KEY = 'operia.business'

export function useApp() {
  const state = useState<AppState | null>('app.state', () => null)
  const currentId = useState<string>('app.business', () => '')
  const toasts = useState<{ id: number, kind: 'info' | 'success' | 'error', text: string }[]>('app.toasts', () => [])
  /** Requêtes en cours lancées par l'utilisateur (les appels silencieux de fond ne comptent pas). */
  const requests = useState<number>('app.requests', () => 0)

  /** Ce navigateur n'est pas (ou plus) reconnu : LockedScreen remplace la page. */
  const locked = useState<boolean>('app.locked', () => false)
  const linkRefused = useState<boolean>('app.linkRefused', () => false)
  /** Code d'un lien d'invitation, en attente du choix d'un mot de passe. */
  const invitation = useState<string>('app.invitation', () => '')

  const business = computed(() => state.value?.businesses.find(b => b.id === currentId.value) ?? null)

  function toast(text: string, kind: 'info' | 'success' | 'error' = 'info') {
    const id = Date.now() + Math.random()
    toasts.value = [...toasts.value, { id, kind, text }]
    setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id) }, kind === 'error' ? 7000 : 3500)
  }

  async function api<T = any>(path: string, opts: { method?: string, body?: any, query?: Record<string, any>, silent?: boolean } = {}): Promise<T> {
    const tracked = !opts.silent
    if (tracked) requests.value++
    try {
      return await $fetch<T>(`/api${path}`, {
        method: (opts.method ?? 'GET') as any,
        body: opts.body,
        query: opts.query,
        headers: currentId.value ? { 'x-business': currentId.value } : {},
      })
    }
    catch (error: any) {
      const message = error?.data?.message ?? error?.message ?? tr('app.unexpectedError')
      if (error?.status === 401) locked.value = true
      else if (!opts.silent) toast(message, 'error')
      throw new Error(message)
    }
    finally {
      if (tracked) requests.value = Math.max(0, requests.value - 1)
    }
  }

  async function refresh() {
    state.value = await api<AppState>('/state')
    setPerson(state.value.me, state.value.team.people)
    // La préférence enregistrée sur le serveur fait foi.
    if (isLocale(state.value.locale) && state.value.locale !== currentLocale()) applyLocale(state.value.locale)
    const stored = import.meta.client ? localStorage.getItem(STORAGE_KEY) ?? '' : ''
    const list = state.value.businesses
    if (!list.some(b => b.id === currentId.value)) {
      currentId.value = list.find(b => b.id === stored)?.id ?? list[0]?.id ?? ''
    }
    return state.value
  }

  /** Fait reconnaître ce navigateur avec le code du lien ouvert par « operia start ». */
  async function openSession(code: string) {
    const opened = await $fetch('/api/session', { method: 'POST', body: { code } }).then(() => true, () => false)
    linkRefused.value = !opened
    if (opened) locked.value = false
  }

  /** Déconnexion. La page est rechargée : aucune donnée affichée ne reste en mémoire. */
  async function signOut() {
    await $fetch('/api/session', { method: 'DELETE' })
    window.location.assign('/')
  }

  function select(id: string) {
    currentId.value = id
    if (import.meta.client) localStorage.setItem(STORAGE_KEY, id)
  }

  /** Change la langue de l'interface et l'enregistre côté serveur. */
  async function setLocale(code: LocaleCode) {
    applyLocale(code)
    await api('/settings/locale', { method: 'PUT', body: { locale: code } })
    if (state.value) {
      state.value.locale = code
      state.value.localeChosen = true
    }
  }

  return { state, business, currentId, toasts, requests, locked, linkRefused, invitation, openSession, signOut, toast, api, refresh, select, setLocale }
}

// ───────────── Événements en direct (SSE) ─────────────

type Handler = (event: LiveEvent) => void
const handlers = new Set<Handler>()
let source: EventSource | null = null

function connect(locked: Ref<boolean>) {
  if (source || !import.meta.client || locked.value) return
  source = new EventSource('/api/events')
  source.onmessage = (message) => {
    try {
      const event = JSON.parse(message.data) as LiveEvent
      for (const handler of handlers) handler(event)
    }
    catch { /* message de maintien de connexion */ }
  }
  source.onerror = async () => {
    source?.close()
    source = null
    // Serveur arrêté : on réessaie. Accès retiré entre-temps : la page de connexion remplace l'interface.
    const session = await $fetch<{ signedIn: boolean }>('/api/session').catch(() => null)
    if (session && !session.signedIn) locked.value = true
    else setTimeout(connect, 3000, locked)
  }
}

/**
 * Réagit aux événements du business courant. `match` filtre par préfixe de type
 * (ex. ['mission.', 'task.']). Les rafales sont regroupées.
 */
export function useLive(match: string[], callback: (event: LiveEvent) => void, delay = 250) {
  const { currentId, locked } = useApp()
  let timer: ReturnType<typeof setTimeout> | null = null
  let last: LiveEvent | null = null
  const handler: Handler = (event) => {
    if (event.businessId && event.businessId !== currentId.value) return
    if (!match.some(prefix => event.type.startsWith(prefix))) return
    last = event
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      if (last) callback(last)
    }, delay)
  }
  onMounted(() => {
    connect(locked)
    handlers.add(handler)
  })
  onBeforeUnmount(() => {
    handlers.delete(handler)
    if (timer) clearTimeout(timer)
  })
}

/** Événements bruts, sans regroupement (indicateurs d'activité en direct). */
export function useLiveRaw(callback: Handler) {
  const { locked } = useApp()
  onMounted(() => {
    connect(locked)
    handlers.add(callback)
  })
  onBeforeUnmount(() => handlers.delete(callback))
}
