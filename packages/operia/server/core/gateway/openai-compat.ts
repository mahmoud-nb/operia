import type { Block, ChatRequest, ChatResponse, ProviderRuntime, StopReason } from './types'
import { GatewayError } from './types'
import { t } from '../i18n'

// Adaptateur « Chat Completions » : le protocole commun à OpenAI, Mistral, Groq,
// OpenRouter, Gemini (point d'accès compatible), DeepSeek, Ollama, LM Studio…
// Volontairement en HTTP direct : aucun de ces fournisseurs n'exige de SDK.

function headers(provider: ProviderRuntime): Record<string, string> {
  return {
    'content-type': 'application/json',
    ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
    ...(provider.options.headers ?? {}),
  }
}

function toMessages(req: ChatRequest): any[] {
  const out: any[] = [{ role: 'system', content: req.system }]
  for (const message of req.messages) {
    if (message.role === 'assistant') {
      const text = message.content.filter(b => b.type === 'text').map(b => (b as any).text).join('\n')
      const calls = message.content.filter(b => b.type === 'tool_use') as Extract<Block, { type: 'tool_use' }>[]
      out.push({
        role: 'assistant',
        content: text || null,
        ...(calls.length
          ? { tool_calls: calls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) }
          : {}),
      })
      continue
    }
    const results = message.content.filter(b => b.type === 'tool_result') as Extract<Block, { type: 'tool_result' }>[]
    for (const result of results) out.push({ role: 'tool', tool_call_id: result.toolUseId, content: result.content })
    const text = message.content.filter(b => b.type === 'text').map(b => (b as any).text).join('\n')
    if (text) out.push({ role: 'user', content: text })
  }
  return out
}

function mapStop(reason: string | undefined, hasCalls: boolean): StopReason {
  if (hasCalls || reason === 'tool_calls' || reason === 'function_call') return 'tool_use'
  if (reason === 'length') return 'max_tokens'
  if (reason === 'content_filter') return 'refusal'
  return 'end'
}

async function request(provider: ProviderRuntime, path: string, init: RequestInit): Promise<any> {
  const base = provider.baseUrl.replace(/\/+$/, '')
  let response: Response
  try {
    response = await fetch(`${base}${path}`, { ...init, headers: headers(provider), signal: AbortSignal.timeout(10 * 60_000) })
  }
  catch (error: any) {
    throw new GatewayError(t('gateway.network', { provider: provider.name, detail: ` (${base}) : ${error?.message ?? error}` }), 'network', true)
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 400)
    // Crédit épuisé : 402 (DeepSeek, OpenRouter) ou 429 « insufficient_quota » (OpenAI).
    if (response.status === 402 || (response.status === 429 && detail.includes('insufficient_quota'))) throw new GatewayError(t('gateway.billing', { provider: provider.name }), 'billing')
    if (response.status === 401 || response.status === 403) throw new GatewayError(t('gateway.authInvalid', { provider: provider.name }), 'auth')
    if (response.status === 404) throw new GatewayError(t('gateway.notFound', { provider: provider.name, detail }), 'not_found')
    if (response.status === 429) throw new GatewayError(t('gateway.rateLimit', { provider: provider.name }), 'rate_limit', true)
    throw new GatewayError(t('gateway.apiError', { provider: provider.name, status: response.status, detail }), 'api', response.status >= 500)
  }
  return response.json()
}

/**
 * Normalise l'usage : `prompt_tokens` inclut les tokens servis par le cache ; on les
 * en retire pour les facturer à leur tarif (OpenAI : prompt_tokens_details.cached_tokens,
 * DeepSeek : prompt_cache_hit_tokens).
 */
export function usageOf(usage: any): ChatResponse['usage'] {
  const prompt = Number(usage?.prompt_tokens ?? 0)
  const cached = Math.min(prompt, Number(usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens ?? 0))
  return { input: prompt - cached, output: Number(usage?.completion_tokens ?? 0), cacheRead: cached, cacheWrite: 0 }
}

export async function openaiChat(provider: ProviderRuntime, req: ChatRequest): Promise<ChatResponse> {
  const maxParam = provider.options.maxTokensParam ?? 'max_tokens'
  const body: Record<string, any> = {
    model: req.model,
    messages: toMessages(req),
    [maxParam]: req.maxTokens ?? 16000,
  }
  if (req.tools?.length) {
    body.tools = req.tools.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } }))
  }

  const data = await request(provider, '/chat/completions', { method: 'POST', body: JSON.stringify(body) })
  const choice = data?.choices?.[0]
  if (!choice) throw new GatewayError(t('gateway.empty', { provider: provider.name }), 'api', true)

  const content: Block[] = []
  const text = typeof choice.message?.content === 'string' ? choice.message.content : ''
  if (text.trim()) content.push({ type: 'text', text })
  const calls: any[] = choice.message?.tool_calls ?? []
  for (const [index, call] of calls.entries()) {
    let input: Record<string, any>
    try {
      const parsed = JSON.parse(call.function?.arguments || '{}')
      input = parsed && typeof parsed === 'object' ? parsed : { __invalid_json: String(call.function?.arguments) }
    }
    catch {
      // Laissé tel quel : la validation du runtime renverra l'erreur au modèle.
      input = { __invalid_json: String(call.function?.arguments ?? '') }
    }
    content.push({ type: 'tool_use', id: call.id || `call_${Date.now()}_${index}`, name: call.function?.name ?? '', input })
  }

  return {
    content,
    stop: mapStop(choice.finish_reason, calls.length > 0),
    model: data.model ?? req.model,
    usage: usageOf(data.usage),
  }
}

export async function openaiModels(provider: ProviderRuntime): Promise<{ id: string, label: string }[]> {
  const data = await request(provider, '/models', { method: 'GET' })
  const list: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : []
  return list
    .map(m => ({ id: String(m.id ?? m.name ?? ''), label: String(m.display_name ?? m.name ?? m.id ?? '') }))
    .filter(m => m.id)
}
