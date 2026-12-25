import { db } from './db'
import { authorOf } from './person'

// Bus d'événements : colonne vertébrale du système. Chaque événement est
//  1. journalisé (audit),
//  2. diffusé à l'interface (SSE),
//  3. transmis au moteur de hooks (automatisations déterministes).

export interface BusEvent {
  id: string
  type: string
  businessId: string | null
  actor: string
  payload: Record<string, any>
  at: string
}

type Listener = (event: BusEvent) => void
type Handler = (event: BusEvent) => Promise<void> | void

const listeners = new Set<Listener>()
const handlers = new Set<Handler>()

// Événements de progression : diffusés en direct mais non conservés.
const TRANSIENT = new Set(['run.progress', 'run.tool', 'chat.typing', 'memory.indexed', 'routine.progress'])

let counter = 0

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Enregistre un traitement interne (moteur de hooks, advisor…). */
export function onEvent(handler: Handler): void {
  handlers.add(handler)
}

export async function emit(
  type: string,
  payload: Record<string, any> = {},
  opts: { businessId?: string | null, actor?: string } = {},
): Promise<BusEvent> {
  const event: BusEvent = {
    id: `${Date.now()}-${++counter}`,
    type,
    businessId: opts.businessId ?? null,
    // En équipe, « user » devient la personne qui a fait la demande.
    actor: authorOf(opts.actor ?? 'system'),
    payload,
    at: new Date().toISOString(),
  }

  if (!TRANSIENT.has(type)) {
    try {
      await db().eventLog.create({
        data: { type, businessId: event.businessId, actor: event.actor, payload: payload as never },
      })
    }
    catch (error) {
      console.error('[bus] cannot log event', type, error)
    }
  }

  for (const listener of listeners) {
    try {
      listener(event)
    }
    catch { /* un client déconnecté ne doit pas bloquer le bus */ }
  }

  // Les traitements internes s'exécutent sans bloquer l'émetteur.
  for (const handler of handlers) {
    Promise.resolve()
      .then(() => handler(event))
      .catch(error => console.error(`[bus] handler failed for ${type}`, error))
  }

  return event
}
