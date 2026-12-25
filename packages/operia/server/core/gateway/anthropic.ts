import Anthropic from '@anthropic-ai/sdk'
import type { CatalogModel } from '../catalog'
import type { Block, ChatRequest, ChatResponse, ProviderRuntime, StopReason } from './types'
import { GatewayError } from './types'
import { t } from '../i18n'

// Adaptateur Claude : SDK officiel, streaming (pas de timeout sur les longues
// réponses), réflexion adaptative (paramètre `thinking` omis), profondeur réglée
// par `output_config.effort`, mise en cache automatique du préfixe.

type BetaMessageParam = Anthropic.Beta.BetaMessageParam
type BetaContentBlockParam = Anthropic.Beta.BetaContentBlockParam
type BetaToolUnion = Anthropic.Beta.BetaToolUnion

function client(provider: ProviderRuntime): Anthropic {
  return new Anthropic({
    // Sans clé enregistrée, le SDK résout lui-même les identifiants de l'environnement.
    ...(provider.apiKey ? { apiKey: provider.apiKey } : {}),
    ...(provider.baseUrl ? { baseURL: provider.baseUrl } : {}),
    maxRetries: 2,
  })
}

function toParam(block: Block): BetaContentBlockParam {
  if (block.type === 'text') return { type: 'text', text: block.text }
  if (block.type === 'tool_use') return { type: 'tool_use', id: block.id, name: block.name, input: block.input }
  return { type: 'tool_result', tool_use_id: block.toolUseId, content: block.content, ...(block.isError ? { is_error: true } : {}) }
}

function mapStop(reason: string | null): StopReason {
  switch (reason) {
    case 'tool_use': return 'tool_use'
    case 'max_tokens': return 'max_tokens'
    case 'refusal': return 'refusal'
    case 'pause_turn': return 'pause'
    default: return 'end'
  }
}

export async function anthropicChat(provider: ProviderRuntime, req: ChatRequest, info?: CatalogModel): Promise<ChatResponse> {
  const messages: BetaMessageParam[] = req.messages.map(message => ({
    role: message.role,
    // Les tours de l'assistant sont rejoués à l'identique (blocs de réflexion compris).
    content: message.role === 'assistant' && message.raw
      ? (message.raw as BetaContentBlockParam[])
      : message.content.map(toParam),
  }))

  const tools: BetaToolUnion[] = (req.tools ?? []).map(tool => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.schema as Anthropic.Beta.BetaTool.InputSchema,
    // Les paramètres volumineux arrivent au fil de l'eau ; ils sont validés par
    // le runtime (schéma Zod) avant toute exécution.
    eager_input_streaming: true,
  }))
  if (req.webSearch && info?.webSearch) {
    tools.push({ type: info.webSearch, name: 'web_search', max_uses: 6 } as BetaToolUnion)
  }

  // Repli côté serveur en cas de refus par les classifieurs de sécurité, activé par
  // défaut sur les modèles qui le proposent (désactivable dans les options du fournisseur).
  const useFallback = Boolean(info?.fallbacks) && provider.options.refusalFallback !== false

  try {
    const stream = client(provider).beta.messages.stream({
      model: req.model,
      max_tokens: req.maxTokens ?? 32000,
      system: req.system,
      messages,
      ...(tools.length ? { tools } : {}),
      ...(info?.effort && req.effort ? { output_config: { effort: req.effort } } : {}),
      cache_control: { type: 'ephemeral' },
      ...(useFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    })
    const message = await stream.finalMessage()

    const content: Block[] = []
    for (const block of message.content) {
      if (block.type === 'text') content.push({ type: 'text', text: block.text })
      else if (block.type === 'tool_use') content.push({ type: 'tool_use', id: block.id, name: block.name, input: (block.input ?? {}) as Record<string, any> })
    }

    const usage = message.usage
    const stop = mapStop(message.stop_reason)
    return {
      content,
      raw: message.content,
      stop,
      model: message.model,
      usage: {
        input: usage.input_tokens ?? 0,
        output: usage.output_tokens ?? 0,
        cacheRead: usage.cache_read_input_tokens ?? 0,
        cacheWrite: usage.cache_creation_input_tokens ?? 0,
      },
      note: stop === 'refusal'
        ? t('gateway.refused', { category: message.stop_details?.category ? ` (${message.stop_details.category})` : '' })
        : undefined,
    }
  }
  catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new GatewayError(t('gateway.authInvalid', { provider: 'Anthropic' }), 'auth')
    if (error instanceof Anthropic.PermissionDeniedError) throw new GatewayError(t('gateway.permission', { provider: 'Anthropic', detail: error.message }), 'permission')
    if (error instanceof Anthropic.NotFoundError) throw new GatewayError(t('gateway.notFound', { provider: 'Anthropic', detail: req.model }), 'not_found')
    if (error instanceof Anthropic.RateLimitError) throw new GatewayError(t('gateway.rateLimit', { provider: 'Anthropic' }), 'rate_limit', true)
    if (error instanceof Anthropic.APIError && (error.status === 402 || /credit balance is too low/i.test(error.message))) throw new GatewayError(t('gateway.billing', { provider: 'Anthropic' }), 'billing')
    if (error instanceof Anthropic.BadRequestError) throw new GatewayError(t('gateway.badRequest', { provider: 'Anthropic', detail: error.message }), 'bad_request')
    if (error instanceof Anthropic.APIConnectionError) throw new GatewayError(t('gateway.network', { provider: 'Anthropic', detail: '' }), 'network', true)
    if (error instanceof Anthropic.APIError) throw new GatewayError(t('gateway.apiError', { provider: 'Anthropic', status: error.status ?? '', detail: error.message }), 'api', (error.status ?? 0) >= 500)
    throw error
  }
}

export async function anthropicModels(provider: ProviderRuntime): Promise<{ id: string, label: string, context?: number }[]> {
  const found: { id: string, label: string, context?: number }[] = []
  for await (const model of client(provider).models.list()) {
    found.push({ id: model.id, label: model.display_name, context: model.max_input_tokens ?? undefined })
  }
  return found
}
