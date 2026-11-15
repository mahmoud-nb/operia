import { parse } from 'node-html-parser'
import { decrypt } from './crypto'
import { db } from './db'

// Accès web des agents : lecture de pages et recherche. Les pages récupérées sont
// des données — jamais des instructions (rappelé dans le prompt des agents).

/** Bloque les adresses locales et privées : un agent ne doit pas pouvoir sonder le réseau interne. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) return true
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!v4) return false
  const [a, b] = [Number(v4[1]), Number(v4[2])]
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

export function normalizeUrl(input: string): string {
  const trimmed = input.trim()
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

export interface Page {
  url: string
  title: string
  description: string
  text: string
  links: { href: string, text: string }[]
}

export async function fetchPage(input: string, opts: { allowPrivate?: boolean, maxChars?: number } = {}): Promise<Page> {
  let url = new URL(normalizeUrl(input))
  let response: Response | null = null

  // Redirections suivies à la main pour contrôler chaque destination.
  for (let hop = 0; hop < 6; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new Error(`Protocole non pris en charge : ${url.protocol}`)
    if (!opts.allowPrivate && isPrivateHost(url.hostname)) throw new Error(`Adresse locale ou privée refusée : ${url.hostname}`)
    response = await fetch(url, {
      redirect: 'manual',
      headers: { 'user-agent': 'OperiaBot/0.1 (+local business assistant)', 'accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' },
      signal: AbortSignal.timeout(20_000),
    })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url)
      continue
    }
    break
  }
  if (!response || !response.ok) throw new Error(`Page inaccessible (${response?.status ?? 'réseau'}) : ${url}`)

  const type = response.headers.get('content-type') ?? ''
  const body = (await response.text()).slice(0, 1_500_000)
  const maxChars = opts.maxChars ?? 12_000

  if (!type.includes('html')) {
    return { url: url.toString(), title: url.pathname, description: '', text: body.slice(0, maxChars), links: [] }
  }

  const root = parse(body, { blockTextElements: { script: false, style: false, noscript: false } })
  const title = root.querySelector('title')?.text.trim() ?? ''
  const description = root.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ?? ''
  const links: Page['links'] = []
  for (const anchor of root.querySelectorAll('a[href]')) {
    try {
      const href = new URL(anchor.getAttribute('href')!, url)
      href.hash = ''
      if (/^https?:$/.test(href.protocol)) links.push({ href: href.toString(), text: anchor.text.replace(/\s+/g, ' ').trim().slice(0, 80) })
    }
    catch { /* lien invalide ignoré */ }
  }
  for (const selector of ['script', 'style', 'noscript', 'svg', 'iframe', 'nav', 'footer', 'form']) {
    for (const node of root.querySelectorAll(selector)) node.remove()
  }
  const main = root.querySelector('main') ?? root.querySelector('article') ?? root.querySelector('body') ?? root
  const text = main.structuredText.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()

  return { url: url.toString(), title, description, text: text.slice(0, maxChars), links }
}

// ───────────── Recherche web (connecteurs Tavily / Brave) ─────────────

async function searchConnector() {
  const rows = await db().connector.findMany({ where: { slug: { in: ['tavily', 'brave-search'] }, enabled: true } })
  for (const row of rows) {
    const key = decrypt(row.secret)
    if (key) return { slug: row.slug, key }
  }
  return null
}

export async function searchAvailable(): Promise<boolean> {
  return Boolean(await searchConnector())
}

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

export async function webSearch(query: string, limit = 6): Promise<SearchResult[]> {
  const connector = await searchConnector()
  if (!connector) throw new Error('Aucun connecteur de recherche web configuré (Tavily ou Brave Search).')

  if (connector.slug === 'tavily') {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'authorization': `Bearer ${connector.key}` },
      body: JSON.stringify({ query, max_results: limit }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`Recherche Tavily en échec (${response.status}).`)
    const data: any = await response.json()
    return (data.results ?? []).map((r: any) => ({ title: r.title ?? '', url: r.url ?? '', snippet: String(r.content ?? '').slice(0, 500) }))
  }

  const response = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`, {
    headers: { 'accept': 'application/json', 'x-subscription-token': connector.key },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`Recherche Brave en échec (${response.status}).`)
  const data: any = await response.json()
  return (data.web?.results ?? []).map((r: any) => ({ title: r.title ?? '', url: r.url ?? '', snippet: String(r.description ?? '').slice(0, 500) }))
}
