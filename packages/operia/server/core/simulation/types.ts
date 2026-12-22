// Matière de la simulation : ce que l'on sait du business, et les textes propres à
// chaque langue de travail (voir fr.ts, en.ts, ar.ts).

import type { Wish } from './goals'

export const SECTORS = ['food', 'hospitality', 'retail', 'wellness', 'trades', 'software', 'agency', 'consulting', 'generic'] as const
export type SectorId = (typeof SECTORS)[number]

export interface SimProspect {
  id: string
  name: string
  stage: string
  score: number | null
  summary: string
  data: Record<string, any>
  stageAt: Date | null
}

export interface Profile {
  id: string
  name: string
  activity: string
  language: string
  sector: SectorId
  place: string
  /** Vend à des organisations (entreprises, commerces, collectivités) plutôt qu'à des particuliers. */
  b2b: boolean
  offer: string
  price: string
  offers: { name: string, price: string }[]
  segments: string[]
  competitors: string[]
  /** Avantage concurrentiel dit par l'utilisateur (ou exemple du secteur). */
  edge: string
  /** Éléments supposés, faute d'information dans la mémoire. */
  assumed: { segments: boolean, competitors: boolean, edge: boolean, price: boolean }
  /** Identifiants des informations manquantes (voir memory.ts, completeness). */
  missing: string[]
  completeness: number
  goals: { name: string, current: number | null, target: number | null, status: string }[]
  indicators: { id: string, name: string, value: number | null, manual: boolean }[]
  prospects: SimProspect[]
  /** Nombre de publications déjà préparées : la suivante prend un autre angle. */
  posts: number
  /** Objectifs que l'utilisateur a formulés lui-même. */
  wishes: Wish[]
  pendingApprovals: string[]
  /** Emails préparés mais pas encore envoyés : on ne prépare pas deux fois le même. */
  awaiting: { target: string, missionId: string | null }[]
  /** Emails déjà envoyés à chaque organisation : une prise de contact, une relance, pas plus. */
  sent: Record<string, number>
  openQuestions: string[]
  openTasks: { title: string, agent: string, horizon: string }[]
  team: { slug: string, name: string, mission: string }[]
  results: { posts: number, interactions: number, emails: number, replies: number, meetings: number }
}

export interface SectorText {
  segments: [string, string, string]
  pains: [string, string, string]
  rivals: [string, string, string]
  offer: string
  price: string
  edge: string
  tools: string
}

/** Prospect fictif, avant enregistrement. */
export interface DraftProspect {
  name: string
  segment: string
  score: number
  need: string
  size: string
  contact: string
  place: string
}

export interface Post { angle: string, title: string, content: string, audience: string }
export interface Email { title: string, summary: string, content: string }

export interface PlanStep { agent: string[], skill?: string, title: string, task: string, why: string, expected: string }
export interface Plan { title: string, rationale: string, steps: (PlanStep & { deliverable: string })[], missingAgent?: string }

/** Textes d'une langue de travail. Chaque fonction s'appuie sur le profil réel du business. */
export interface Pack {
  sectors: Record<SectorId, SectorText>
  /** Formes de noms d'organisations, choisies d'après le segment visé. */
  orgs: { match: RegExp, forms: string[] }[]
  defaultOrgs: string[]
  names: string[]
  sizes: string[]
  contacts: string[]
  footer: string
  assumedNote: (items: string[]) => string
  assumedLabels: { segments: string, competitors: string, edge: string, price: string }
  checks: string[]

  extract: (p: Profile, facts: { segments: string[], prices: string[] }) => { summary: string, identity: string, offer: string, customers: string, segmentSummary: (name: string) => string, priceName: string, done: string }
  questions: (p: Profile) => Record<'customers' | 'competitors' | 'pricing' | 'edge' | 'goals', { question: string, why: string, answer: string }>
  answerFor: (p: Profile, topic: string) => string

  plans: Record<'acquisition' | 'content' | 'competitors' | 'roadmap' | 'followup' | 'presence', (p: Profile, request: string) => Plan>
  planReady: (plan: { title: string, steps: number }, note: string) => string
  missingAgent: (role: string) => string
  chat: {
    intro: (p: Profile) => string
    noted: string
    noteHeading: string
    noteReason: string
    status: (p: Profile) => string
    next: (p: Profile) => string
    prospects: (p: Profile) => string
    memory: (p: Profile) => string
    team: (p: Profile) => string
    approvals: (p: Profile) => string
    costs: string
    stage: (name: string, stage: string) => string
    indicator: (name: string, value: string) => string
  }

  deliverables: {
    positioning: (p: Profile) => string
    market: (p: Profile) => string
    competitors: (p: Profile) => string
    prospects: (p: Profile, list: DraftProspect[]) => string
    account: (p: Profile, target: DraftProspect) => string
    contentStrategy: (p: Profile) => string
    postNote: (p: Profile, post: Post, channel: string) => string
    emailNote: (p: Profile, targets: string[]) => string
    webPresence: (p: Profile) => string
    seo: (p: Profile) => string
    roadmap: (p: Profile) => string
    report: (p: Profile) => string
    budget: (p: Profile) => string
    pricing: (p: Profile) => string
    tech: (p: Profile) => string
    generic: (p: Profile, title: string, task: string) => string
  }
  posts: ((p: Profile) => Post)[]
  article: (p: Profile) => { title: string, content: string, keyword: string }
  email: (p: Profile, target: DraftProspect) => Email
  followUp: (p: Profile, target: DraftProspect) => Email
  prospectSummary: (d: DraftProspect) => string
  competitorSummary: (p: Profile, name: string) => string

  consolidate: {
    review: string
    title: string
    none: string
    waiting: string
    next: string
    approvals: (n: number) => string
    prospects: (names: string[]) => string
    steps: { publish: string, contact: string, time: string, memory: string, roadmap: string }
  }
  activation: (p: Profile) => {
    goals: { name: string, metric: string, target: string, deadline: string }[]
    roadmap: { title: string, description: string, horizon: 'now' | 'next' | 'later', agents: string[], skill?: string, priority: number }[]
    done: string
  }
  review: (p: Profile) => { kind: 'opportunity' | 'risk' | 'improvement', title: string, detail: string, why: string }[]
  reviewDone: string
  advice: {
    post: (p: Profile, content: string) => { summary: string, points: { kind: 'ok' | 'warn' | 'tip', text: string }[], suggestion: string }
    email: (p: Profile, content: string) => { summary: string, points: { kind: 'ok' | 'warn' | 'tip', text: string }[], suggestion: string }
    /** Contenu auquel il ne manque rien : l'avis le dit, sans inventer de correction. */
    ready: Record<'post' | 'email', { summary: string, points: { kind: 'ok' | 'warn' | 'tip', text: string }[] }>
    deal: { summary: string, points: { kind: 'ok' | 'warn' | 'tip', text: string }[] }
    other: { summary: string, points: { kind: 'ok' | 'warn' | 'tip', text: string }[] }
    question: string
    questionTip: string
    done: string
  }
}
