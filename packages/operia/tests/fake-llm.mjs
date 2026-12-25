// Faux fournisseur LLM local : imite l'API Messages d'Anthropic (flux SSE) et
// l'API Chat Completions. Sert à vérifier les adaptateurs sans clé ni coût.
import http from 'node:http'

const log = []

const CONCEPTS = [
  ['price', 'prices', 'pricing', 'tarif', 'tarifs', 'prix', 'cost', 'costs', 'expensive', 'cheap', 'subscription', 'abonnement'],
  ['competitor', 'competitors', 'concurrent', 'concurrents', 'rival', 'rivals', 'alternative', 'alternatives'],
  ['customer', 'customers', 'client', 'clients', 'buyer', 'buyers'],
]
function fakeEmbedding(text) {
  const vector = Array.from({ length: 24 }, () => 0)
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
    CONCEPTS.forEach((family, index) => { if (family.includes(word)) vector[index] += 3 })
    let h = 0
    for (const char of word) h = (h * 31 + char.charCodeAt(0)) >>> 0
    vector[3 + (h % 21)] += 0.2
  }
  const norm = Math.hypot(...vector) || 1
  return vector.map(value => value / norm)
}
const hasToolResult = messages => messages.some(m => Array.isArray(m.content) ? m.content.some(b => b.type === 'tool_result') : m.role === 'tool')

function sse(res, events) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  res.end()
}

const server = http.createServer((req, res) => {
  let raw = ''
  req.on('data', c => (raw += c))
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : {}
    const url = req.url

    if (url === '/__log') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(log))
    }

    if (url.startsWith('/v1/messages')) {
      log.push({
        api: 'anthropic', url, model: body.model, stream: body.stream, beta: req.headers['anthropic-beta'], key: req.headers['x-api-key'],
        fallbacks: body.fallbacks, output_config: body.output_config, cache_control: body.cache_control, thinking: body.thinking, temperature: body.temperature,
        tools: (body.tools ?? []).map(t => ({ name: t.name, type: t.type, eager: t.eager_input_streaming })), max_tokens: body.max_tokens,
        lastRole: body.messages.at(-1).role, system: typeof body.system === 'string' ? body.system.length : 'blocks',
      })
      const base = { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 300, cache_creation_input_tokens: 0 } }
      const canSearch = (body.tools ?? []).some(t => t.name === 'memory_search')
      if (!hasToolResult(body.messages) && canSearch) {
        return sse(res, [
          ['message_start', { type: 'message_start', message: base }],
          ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Je consulte la mémoire.' } }],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
          ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_fake_1', name: 'memory_search', input: {} } }],
          ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"query": "cli' } }],
          ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'ents cibles"}' } }],
          ['content_block_stop', { type: 'content_block_stop', index: 1 }],
          ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 40 } }],
          ['message_stop', { type: 'message_stop' }],
        ])
      }
      return sse(res, [
        ['message_start', { type: 'message_start', message: base }],
        ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Réponse finale du faux modèle ' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Claude (adaptateur Anthropic).' } }],
        ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 80 } }],
        ['message_stop', { type: 'message_stop' }],
      ])
    }

    // Compte sans crédit, comme DeepSeek.
    if (url === '/ds/chat/completions') {
      res.writeHead(402, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'Insufficient Balance' } }))
    }

    if (url.endsWith('/chat/completions')) {
      log.push({ api: 'openai', url, model: body.model, auth: req.headers.authorization, tools: (body.tools ?? []).map(t => t.function.name), roles: body.messages.map(m => m.role), results: body.messages.filter(m => m.role === 'system').map(m => String(m.content)).join('\n').match(/## Measured results of past actions[\s\S]*?(?=\n## |$)/)?.[0], max_tokens: body.max_tokens, max_completion_tokens: body.max_completion_tokens })
      // Modèle toujours en panne : sert à vérifier le repli automatique.
      if (body.model === 'fake-broken') {
        res.writeHead(503, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: { message: 'fake-broken is unavailable' } }))
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      // Consolidation d'une mission : l'orchestrateur juge chaque étape faible (escalade).
      if ((body.tools ?? []).some(t => t.function.name === 'step_review') && !hasToolResult(body.messages)) {
        const text = body.messages.filter(m => m.role === 'user').map(m => (typeof m.content === 'string' ? m.content : '')).join('\n')
        const ids = [...text.matchAll(/task id: ([a-z0-9]+)/g)].map(m => m[1])
        if (ids.length) {
          return res.end(JSON.stringify({
            model: body.model,
            choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: ids.map((id, i) => ({ id: `call_review_${i}`, type: 'function', function: { name: 'step_review', arguments: JSON.stringify({ task_id: id, score: 1, comment: 'Too vague.' }) } })) } }],
            usage: { prompt_tokens: 800, completion_tokens: 40 },
          }))
        }
      }
      // Demande d'un travail qui revient : l'orchestrateur propose une routine.
      if (!hasToolResult(body.messages) && (body.tools ?? []).some(t => t.function.name === 'routine_propose') && JSON.stringify(body.messages.at(-1)).includes('ROUTINE-TEST')) {
        const routine = { name: 'Publication du lundi', description: 'Une publication par semaine', every: 'week', day: 1, hour: 8, steps: [{ type: 'collect_results', title: 'Lire les résultats' }, { type: 'research', title: 'Trouver un sujet', task: 'Cherche un sujet.' }, { type: 'post', title: 'Écrire', task: 'Écris la publication.' }] }
        return res.end(JSON.stringify({
          model: body.model,
          choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_routine', type: 'function', function: { name: 'routine_propose', arguments: JSON.stringify(routine) } }] } }],
          usage: { prompt_tokens: 900, completion_tokens: 120 },
        }))
      }
      // La même tâche demandée deux fois, à la ponctuation près.
      if (!hasToolResult(body.messages) && (body.tools ?? []).some(t => t.function.name === 'task_create') && JSON.stringify(body.messages.at(-1)).includes('TASK-TEST')) {
        const titles = ['Vérifier l’article 29', 'vérifier l’article 29 !']
        return res.end(JSON.stringify({
          model: body.model,
          choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: titles.map((title, i) => ({ id: `call_task_${i}`, type: 'function', function: { name: 'task_create', arguments: JSON.stringify({ title }) } })) } }],
          usage: { prompt_tokens: 900, completion_tokens: 60 },
        }))
      }
      const canSearch = (body.tools ?? []).some(t => t.function.name === 'memory_search')
      if (!hasToolResult(body.messages) && canSearch) {
        return res.end(JSON.stringify({
          model: body.model,
          choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_fake_1', type: 'function', function: { name: 'memory_search', arguments: '{"query":"concurrents"}' } }] } }],
          usage: { prompt_tokens: 900, completion_tokens: 30 },
        }))
      }
      return res.end(JSON.stringify({
        model: body.model,
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Réponse finale du faux modèle (adaptateur compatible OpenAI).' } }],
        usage: { prompt_tokens: 1100, completion_tokens: 60 },
      }))
    }

    // Catalogue public de tarifs au format d'OpenRouter (prix par token, en dollars).
    if (url === '/api/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        data: [
          { id: 'fakeco/fake-large', pricing: { prompt: '0.000002', completion: '0.000008', input_cache_read: '0.0000002' } },
          { id: 'fakeco/fake-large:free', pricing: { prompt: '0', completion: '0' } },
          { id: 'otherco/fake-mini-2', pricing: { prompt: '0.0000001', completion: '0.0000004' } },
          { id: 'anthropic/claude-opus-5.5', pricing: { prompt: '0.000004', completion: '0.00002', input_cache_read: '0.0000004' } },
        ],
      }))
    }

    // Embeddings compatibles OpenAI : un « sens » rudimentaire par familles de mots,
    // pour vérifier qu'une recherche trouve un extrait sans mot en commun.
    if (url.endsWith('/embeddings')) {
      const inputs = Array.isArray(body.input) ? body.input : [body.input]
      log.push({ api: 'embeddings', url, model: body.model, count: inputs.length, auth: req.headers.authorization })
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        data: inputs.map((text, index) => ({ index, embedding: fakeEmbedding(String(text)) })),
        usage: { prompt_tokens: Math.ceil(inputs.join(' ').length / 4) },
      }))
    }

    // Soldes : /ds imite DeepSeek, /or OpenRouter (la clé décide de ce qu'elle a le droit de lire).
    const key = String(req.headers.authorization ?? '').replace('Bearer ', '')
    const json = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
    if (url === '/ds/user/balance') {
      log.push({ api: 'balance', url, auth: key })
      if (key === 'sk-bad') return json(401, { error: { message: 'invalid' } })
      const total = key === 'sk-empty' ? '0.00' : '1.30'
      return json(200, { is_available: key !== 'sk-empty', balance_infos: [{ currency: 'CNY', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }, { currency: 'USD', total_balance: total, granted_balance: '0.00', topped_up_balance: total }] })
    }
    if (url === '/or/credits') return key === 'sk-management' ? json(200, { data: { total_credits: 20, total_usage: 7.5 } }) : json(403, { error: { message: 'Only management keys can perform this operation' } })
    if (url === '/or/key') return json(200, { data: { limit: key === 'sk-capped' ? 10 : null, limit_remaining: key === 'sk-capped' ? 4.25 : null, usage: 5.75 } })

    if (url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ data: [{ id: 'fake-large' }, { id: 'fake-mini' }, { id: 'fake-embed-v1' }] }))
    }

    res.writeHead(404)
    res.end('not found')
  })
})
const PORT = Number(process.env.FAKE_LLM_PORT ?? 4799)
server.listen(PORT, '127.0.0.1', () => console.log(`faux LLM sur http://127.0.0.1:${PORT}`))
