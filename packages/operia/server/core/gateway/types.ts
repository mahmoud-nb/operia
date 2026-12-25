// Format interne de la passerelle LLM, indépendant des fournisseurs.
// Chaque adaptateur traduit ce format vers / depuis l'API de son fournisseur.

export type Block =
  | { type: 'text', text: string }
  | { type: 'tool_use', id: string, name: string, input: Record<string, any> }
  | { type: 'tool_result', toolUseId: string, content: string, isError?: boolean }

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: Block[]
  /** Contenu natif du fournisseur, renvoyé tel quel au tour suivant (blocs de réflexion, outils serveur…). */
  raw?: unknown
}

export interface ToolDef {
  name: string
  description: string
  /** JSON Schema des paramètres. */
  schema: Record<string, any>
}

export type Effort = 'low' | 'medium' | 'high'

export interface ChatRequest {
  model: string
  system: string
  messages: ChatMessage[]
  tools?: ToolDef[]
  maxTokens?: number
  effort?: Effort
  /** Demande l'outil de recherche web natif du fournisseur, s'il existe. */
  webSearch?: boolean
  /** Contexte d'appel (utilisé par le mode simulation et le journal). */
  meta?: Record<string, any>
}

export interface Usage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export type StopReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'pause'

export interface ChatResponse {
  content: Block[]
  raw?: unknown
  stop: StopReason
  usage: Usage
  /** Modèle ayant réellement servi la réponse (peut différer en cas de repli). */
  model: string
  note?: string
}

export interface ProviderRuntime {
  id: string
  /** Nom affiché dans les messages. */
  name: string
  kind: 'anthropic' | 'openai-compat' | 'simulation'
  baseUrl: string
  apiKey: string
  options: Record<string, any>
}

/** Erreur de fournisseur avec un message exploitable par l'utilisateur. */
/** Erreurs qui concernent tout un fournisseur (panne, clé, débit, crédit épuisé), et pas la qualité d'un modèle. */
export const PROVIDER_WIDE_ERRORS = new Set(['network', 'auth', 'permission', 'rate_limit', 'billing'])

export class GatewayError extends Error {
  constructor(message: string, public readonly code: string = 'provider_error', public readonly retryable = false) {
    super(message)
    this.name = 'GatewayError'
  }
}
