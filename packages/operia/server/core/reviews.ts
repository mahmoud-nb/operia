import crypto from 'node:crypto'
import { createError } from 'h3'
import { emit } from './bus'
import { decrypt, encrypt } from './crypto'
import { db, setSetting } from './db'
import { contentLocale, fail, intlOf, LOCALES, tl, uiLocale, type Locale } from './i18n'
import { requireFeature } from './license'
import { authorOf } from './person'
import { defaultAuthor } from './reports'
import { reviewAddress, saveReviewAddress } from './review-address'
import { httpsAddress, teamAddress } from './team'

// Relecture par le client. Un responsable envoie un lien ; le client lit les contenus qui y
// figurent, sans compte, et répond : « j'accepte » ou « à corriger », avec un commentaire.
//
//  - Sa réponse ne publie et ne valide rien : elle s'affiche sur le contenu en attente, et
//    la décision reste au responsable. Le texte exact qu'il a accepté est conservé.
//  - Il ne voit que le titre, le canal, le destinataire et le texte des contenus du lien :
//    ni les notes internes, ni les vérifications, ni le reste d'Operia.
//  - Une nouvelle version ne lui parvient que si un responsable l'ajoute au lien.
//  - Le code du lien se trouve après le « # » de l'adresse : il n'apparaît ni dans les
//    journaux des serveurs web, ni dans les aperçus de lien des messageries.

const DAY = 86_400_000
export const REVIEW_DAYS = [7, 14, 30, 90]
/** Ajouter un contenu laisse au client au moins ce délai pour répondre. */
const MIN_DAYS = 7
const MAX_ITEMS = 50
const MAX_COMMENT = 2000
/** Réponses acceptées par lien et par heure : largement assez pour une personne. */
const MAX_ANSWERS = 120
/** Contenus destinés à l'extérieur ; les décisions et actions internes ne s'envoient pas. */
const TYPES = ['publication', 'email']

const digest = (value: string) => crypto.createHash('sha256').update(value).digest('hex')
const contentOf = (approval: { payload: unknown }) => String((approval.payload as Record<string, any> | null)?.content ?? '')
const payloadOf = (approval: { payload: unknown }) => (approval.payload ?? {}) as Record<string, any>
const line = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export const isReviewable = (approval: { type: string, status: string, payload: unknown }): boolean =>
  approval.status === 'pending' && TYPES.includes(approval.type) && !payloadOf(approval).execution && Boolean(contentOf(approval).trim())

type LinkState = 'active' | 'expired' | 'revoked'
const stateOf = (link: { revokedAt: Date | null, expiresAt: Date }): LinkState => (link.revokedAt ? 'revoked' : link.expiresAt.getTime() <= Date.now() ? 'expired' : 'active')

// ───────────── Côté équipe ─────────────

/** Adresse où un client peut ouvrir un lien ; vide si Operia ne répond que sur cet ordinateur. */
export const publicAddress = (): string => reviewAddress() || teamAddress()

export function setReviewAddress(value: unknown): void {
  const address = httpsAddress(value)
  // L'interface ne répond plus à cette adresse : celle de l'équipe doit rester la sienne.
  if (address && address === teamAddress()) fail('reviews.addressTaken')
  saveReviewAddress(address)
}

/** Contenus choisis, vérifiés : du business affiché, en attente, et présentables à un client. */
async function chosen(businessId: string, value: unknown): Promise<string[]> {
  const ids = [...new Set(Array.isArray(value) ? value.map(String) : [])]
  if (!ids.length) fail('reviews.nothingChosen')
  if (ids.length > MAX_ITEMS) fail('reviews.tooManyItems', { n: MAX_ITEMS })
  const approvals = await db().approval.findMany({ where: { businessId, id: { in: ids } } })
  if (approvals.length !== ids.length || !approvals.every(isReviewable)) fail('reviews.notReviewable')
  return ids
}

export async function createReviewLink(businessId: string, input: Record<string, any>) {
  await requireFeature('reviews')
  const recipient = line(input.recipient, 80)
  if (!recipient) fail('reviews.recipientRequired')
  const ids = await chosen(businessId, input.approvals)
  const sender = line(input.sender, 120)
  // Le nom de l'expéditeur est celui des rapports : il n'est saisi qu'une fois.
  if (sender) await setSetting('report.author', sender)
  const code = crypto.randomBytes(32).toString('base64url')
  const days = REVIEW_DAYS.includes(Number(input.days)) ? Number(input.days) : 14
  const link = await db().reviewLink.create({
    data: {
      businessId,
      recipient,
      sender,
      message: String(input.message ?? '').trim().slice(0, 1000),
      hash: digest(code),
      code: encrypt(code),
      createdBy: authorOf('user'),
      expiresAt: new Date(Date.now() + days * DAY),
      items: { create: ids.map(approvalId => ({ approvalId })) },
    },
  })
  await emit('review.sent', { id: link.id, title: recipient, n: ids.length }, { businessId, actor: 'user' })
  return reviewInvite(link.id)
}

/** Ajoute des contenus (ou une nouvelle version) à un lien que le client a déjà. */
export async function addToReviewLink(id: string, input: Record<string, any>) {
  await requireFeature('reviews')
  const link = await db().reviewLink.findUniqueOrThrow({ where: { id }, include: { items: { select: { approvalId: true } } } })
  if (stateOf(link) !== 'active') fail('reviews.linkClosed')
  const known = new Set(link.items.map(item => item.approvalId))
  const ids = (await chosen(link.businessId, input.approvals)).filter(item => !known.has(item))
  if (known.size + ids.length > MAX_ITEMS) fail('reviews.tooManyItems', { n: MAX_ITEMS })
  if (ids.length) {
    await db().reviewLink.update({
      where: { id },
      data: {
        expiresAt: new Date(Math.max(link.expiresAt.getTime(), Date.now() + MIN_DAYS * DAY)),
        items: { create: ids.map(approvalId => ({ approvalId })) },
      },
    })
    await emit('review.sent', { id, title: link.recipient, n: ids.length }, { businessId: link.businessId, actor: 'user' })
  }
  return reviewInvite(id)
}

export async function revokeReviewLink(id: string): Promise<void> {
  const link = await db().reviewLink.findUniqueOrThrow({ where: { id } })
  if (link.revokedAt) return
  await db().reviewLink.update({ where: { id }, data: { revokedAt: new Date() } })
  await emit('review.revoked', { id, title: link.recipient }, { businessId: link.businessId, actor: 'user' })
}

/** De quoi transmettre le lien : son code et un message prêt à envoyer. Operia n'envoie rien. */
export async function reviewInvite(id: string) {
  const link = await db().reviewLink.findUniqueOrThrow({ where: { id }, include: { items: true, business: { select: { language: true } } } })
  if (stateOf(link) !== 'active') fail('reviews.linkClosed')
  const code = decrypt(link.code)
  // Base copiée vers une autre installation : elle n'a pas la clé qui a chiffré ce code.
  if (!code) fail('reviews.codeLost')
  const lang = contentLocale(link.business.language)
  const approvals = await db().approval.findMany({ where: { id: { in: link.items.map(item => item.approvalId) }, status: 'pending' }, select: { id: true, payload: true } })
  // Sans réponse, ou dont le texte a été repris depuis : ce que le client a encore à lire.
  const n = approvals.filter((approval) => {
    const item = link.items.find(entry => entry.approvalId === approval.id)!
    return !item.answer || item.content !== contentOf(approval)
  }).length
  return {
    id,
    recipient: link.recipient,
    code,
    address: publicAddress(),
    /** « {url} » est remplacé par l'interface, qui connaît l'adresse affichée. */
    text: [
      tl(lang, 'reviews.invite.hello', { name: link.recipient }),
      tl(lang, `reviews.invite.${n === 0 ? 'none' : n === 1 ? 'one' : 'many'}`, { n }),
      '{url}',
      tl(lang, n === 0 ? 'reviews.invite.until' : 'reviews.invite.how', { date: dateLabel(lang, link.expiresAt) }),
      link.sender,
    ].filter(Boolean).join('\n\n'),
  }
}

export async function reviewLinks(businessId: string) {
  const links = await db().reviewLink.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: 50, include: { items: true } })
  const approvals = await db().approval.findMany({ where: { id: { in: links.flatMap(link => link.items.map(item => item.approvalId)) } }, select: { id: true, title: true, status: true, payload: true } })
  const byId = new Map(approvals.map(approval => [approval.id, approval]))
  return {
    sender: await defaultAuthor(),
    address: publicAddress(),
    days: REVIEW_DAYS,
    links: links.map(link => ({
      id: link.id,
      recipient: link.recipient,
      state: stateOf(link),
      createdBy: link.createdBy,
      createdAt: link.createdAt,
      expiresAt: link.expiresAt,
      seenAt: link.seenAt,
      items: link.items.flatMap((item) => {
        const approval = byId.get(item.approvalId)
        return approval ? [{ approvalId: item.approvalId, title: approval.title, status: approval.status, ...answerView(item, approval) }] : []
      }),
    })),
  }
}

/** Réponse d'un client, telle que l'équipe la voit. « changed » : le texte n'est plus celui qu'il a lu. */
function answerView(item: { answer: string, comment: string, content: string, source: string, answeredAt: Date | null }, approval: { payload: unknown }) {
  return { answer: item.answer, comment: item.comment, answeredAt: item.answeredAt, local: item.source === 'local', changed: Boolean(item.answer) && item.content !== contentOf(approval) }
}

export type Review = ReturnType<typeof answerView> & { linkId: string, recipient: string, open: boolean, seen: boolean, content: string }

/** Où en est chaque contenu avec les clients à qui il a été envoyé. */
export async function reviewsOf(approvals: { id: string, payload: unknown }[]): Promise<Map<string, Review[]>> {
  const result = new Map<string, Review[]>()
  if (!approvals.length) return result
  const byId = new Map(approvals.map(approval => [approval.id, approval]))
  const items = await db().reviewItem.findMany({ where: { approvalId: { in: [...byId.keys()] } }, orderBy: { createdAt: 'asc' }, include: { link: true } })
  for (const item of items) {
    const open = stateOf(item.link) === 'active'
    // Lien fermé sans réponse : il n'y a plus rien à attendre ni à montrer.
    if (!open && !item.answer) continue
    const review: Review = { ...answerView(item, byId.get(item.approvalId)!), linkId: item.linkId, recipient: item.link.recipient, open, seen: Boolean(item.link.seenAt), content: item.answer ? item.content : '' }
    result.set(item.approvalId, [...result.get(item.approvalId) ?? [], review])
  }
  return result
}

/** Un client a encore ce contenu entre les mains : rien à faire avant sa réponse. */
export const awaitsClient = (reviews: Review[] | undefined): boolean => Boolean(reviews?.some(review => review.open && (!review.answer || review.changed)))

// ───────────── Côté client ─────────────

const dateLabel = (lang: string, date: Date) => date.toLocaleDateString(intlOf(lang), { day: 'numeric', month: 'long', year: 'numeric' })
const refuse = (statusCode: number, lang: string, key: string) => createError({ statusCode, message: tl(lang, `reviews.page.${key}`) })

/** Première langue du navigateur qu'Operia connaît : avant d'ouvrir le lien, celle du client est inconnue. */
export function browserLocale(header: string | undefined): Locale {
  const wanted = (header ?? '').toLowerCase().split(',').map(part => part.trim().slice(0, 2))
  return wanted.map(code => LOCALES.find(locale => locale === code)).find(Boolean) ?? uiLocale()
}

async function opened(code: unknown, lang: string) {
  const text = String(code ?? '')
  const link = /^[\w-]{43}$/.test(text)
    ? await db().reviewLink.findUnique({ where: { hash: digest(text) }, include: { items: { orderBy: { createdAt: 'asc' } }, business: { select: { name: true, language: true } } } })
    : null
  // Inconnu, expiré ou retiré : la même réponse, pour ne rien apprendre à qui essaie des codes.
  if (!link || stateOf(link) !== 'active') throw refuse(404, lang, 'badLink')
  return link
}

type OpenLink = Awaited<ReturnType<typeof opened>>

async function pageView(link: OpenLink) {
  const lang = contentLocale(link.business.language)
  const approvals = await db().approval.findMany({ where: { businessId: link.businessId, id: { in: link.items.map(item => item.approvalId) } } })
  const byId = new Map(approvals.map(approval => [approval.id, approval]))
  // Une nouvelle version ajoutée au lien remplace la précédente, dont elle garde la remarque.
  const replaced = new Map(approvals.filter(a => payloadOf(a).revisionOf).map(a => [String(payloadOf(a).revisionOf), a.id]))
  const items = link.items.flatMap((item) => {
    const approval = byId.get(item.approvalId)
    if (!approval || replaced.has(approval.id)) return []
    const payload = payloadOf(approval)
    const pending = approval.status === 'pending'
    const content = contentOf(approval)
    const changed = pending && Boolean(item.answer) && item.content !== content
    const state = pending
      ? (changed || !item.answer ? 'todo' : item.answer)
      : item.answer === 'approved' ? 'approved' : ['revising', 'revised'].includes(approval.status) ? 'progress' : 'closed'
    const before = link.items.find(other => other.approvalId === payload.revisionOf)
    // Traité par l'équipe : on montre ce que le client a lu, jamais un texte qu'il n'a pas vu.
    const shown = pending ? content : item.content
    return [{
      id: item.id,
      title: approval.title,
      kind: approval.type,
      channel: String(payload.channel ?? ''),
      target: approval.type === 'email' ? String(payload.target ?? '') : '',
      version: Number(payload.version) || 1,
      content: shown,
      digest: digest(shown),
      state,
      open: pending,
      changed,
      comment: item.comment,
      asked: before?.answer === 'changes' ? before.comment : '',
      answered: item.answeredAt ? dateLabel(lang, item.answeredAt) : '',
    }]
  })
  return {
    lang,
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    recipient: link.recipient,
    sender: link.sender,
    business: link.business.name,
    message: link.message,
    expires: dateLabel(lang, link.expiresAt),
    items,
  }
}

/** Ouverture de la page. Depuis l'ordinateur d'Operia, c'est un aperçu : le client n'a encore rien vu. */
export async function openReview(code: unknown, lang: string, local: boolean) {
  const link = await opened(code, lang)
  if (!local) {
    await db().reviewLink.update({ where: { id: link.id }, data: { seenAt: new Date() } })
    if (!link.seenAt) await emit('review.opened', { id: link.id, title: link.recipient }, { businessId: link.businessId, actor: `client:${link.recipient}` })
  }
  return pageView(link)
}

const recent = new Map<string, { n: number, until: number }>()
function tooMany(linkId: string): boolean {
  const now = Date.now()
  for (const [id, entry] of recent) if (entry.until <= now) recent.delete(id)
  const entry = recent.get(linkId) ?? { n: 0, until: now + 3_600_000 }
  recent.set(linkId, { ...entry, n: entry.n + 1 })
  return entry.n >= MAX_ANSWERS
}

export async function answerReview(input: Record<string, any>, browserLang: string, local: boolean) {
  const link = await opened(input.code, browserLang)
  const lang = contentLocale(link.business.language)
  const item = link.items.find(entry => entry.id === String(input.item ?? ''))
  const answer = String(input.answer ?? '')
  if (!item || !['approved', 'changes'].includes(answer)) throw refuse(400, lang, 'unknown')
  const comment = String(input.comment ?? '').trim().slice(0, MAX_COMMENT)
  if (answer === 'changes' && !comment) throw refuse(400, lang, 'commentRequired')
  if (tooMany(link.id)) throw refuse(429, lang, 'tooMany')

  const approval = await db().approval.findFirst({ where: { id: item.approvalId, businessId: link.businessId } })
  if (approval?.status !== 'pending') throw refuse(409, lang, 'closed')
  const content = contentOf(approval)
  // Il répond sur le texte qu'il a sous les yeux, pas sur une version modifiée entre-temps.
  if (digest(content) !== String(input.digest ?? '')) throw refuse(409, lang, 'outdated')

  if (item.answer !== answer || item.comment !== comment || item.content !== content) {
    await db().reviewItem.update({ where: { id: item.id }, data: { answer, comment, content, source: local ? 'local' : 'link', answeredAt: new Date() } })
    await emit(answer === 'approved' ? 'review.approved' : 'review.changes', { id: approval.id, type: approval.type, title: approval.title, comment }, { businessId: link.businessId, actor: `client:${link.recipient}` })
  }
  return pageView(await opened(input.code, browserLang))
}
