import { Activity, BadgeCheck, BookOpen, Bot, Brain, Coins, FileChartColumn, FileText, HelpCircle, KeyRound, Languages, LayoutDashboard, Lightbulb, ListChecks, MessageSquare, Network, Palette, Plug, ScrollText, Settings, ShieldCheck, Target, TrendingUp, Trophy, Users, Workflow, Zap } from 'lucide-vue-next'
import type { Component } from 'vue'
import { can, type Role } from './usePerson'

// Menu, recherche et panneau d'aide partagent cette liste : un seul nom par rubrique.
//  - « Pilotage » : ce qui sert tous les jours ;
//  - « Business » : l'entreprise, ses agents et ce qui les relie au reste ;
//  - les réglages, en bas du menu à côté de la version ;
//  - la documentation, dans la barre du haut à côté de la recherche.

export interface NavItem {
  /** Clé du nom (nav.<id>), des mots de recherche (nav.keywords.<id>) et du guide de la page. */
  id: string
  to: string
  icon: Component
  /** Autres adresses de la même rubrique. */
  also?: string[]
  /** Rôle nécessaire en équipe ; absent : tout le monde. */
  role?: Role
}

export const PILOT_NAV: NavItem[] = [
  { id: 'dashboard', to: '/', icon: LayoutDashboard },
  { id: 'chat', to: '/chat', icon: MessageSquare },
  { id: 'approvals', to: '/approvals', icon: ShieldCheck },
  { id: 'tasks', to: '/tasks', icon: ListChecks },
  { id: 'pipeline', to: '/pipeline', icon: Target },
  { id: 'advisor', to: '/advisor', icon: Lightbulb },
  { id: 'reports', to: '/reports', icon: FileChartColumn },
]

export const BUSINESS_NAV: NavItem[] = [
  { id: 'memory', to: '/memory', icon: Brain },
  { id: 'agents', to: '/agents', icon: Bot, also: ['/architecture'] },
  { id: 'activity', to: '/activity', icon: Activity },
  { id: 'automation', to: '/automation', icon: Zap, also: ['/workflows', '/routines'] },
  { id: 'connectors', to: '/connectors', icon: Plug, role: 'admin' },
  { id: 'journal', to: '/journal', icon: ScrollText },
]

export const SETTINGS_NAV: NavItem = { id: 'settings', to: '/settings', icon: Settings }
export const DOCS_NAV: NavItem = { id: 'docs', to: '/docs', icon: BookOpen }

/** Toutes les pages, pour la recherche et le panneau d'aide. */
export const ALL_NAV: NavItem[] = [...PILOT_NAV, ...BUSINESS_NAV, SETTINGS_NAV, DOCS_NAV]

/** Endroits précis d'une page, proposés seulement par la recherche (nav.shortcuts.<id>). */
export const SHORTCUTS: NavItem[] = [
  { id: 'results', to: '/approvals?tab=results', icon: TrendingUp },
  { id: 'goals', to: '/?focus=goals', icon: Trophy },
  { id: 'deliverables', to: '/activity?tab=missions', icon: FileText },
  { id: 'costs', to: '/journal?tab=costs', icon: Coins },
  { id: 'questions', to: '/memory?tab=questions', icon: HelpCircle },
  { id: 'templates', to: '/automation?tab=workflows', icon: Workflow },
  { id: 'orgchart', to: '/architecture', icon: Network },
  { id: 'models', to: '/settings?tab=models', icon: KeyRound, role: 'admin' },
  { id: 'reportBrand', to: '/reports?brand=1', icon: Palette, role: 'admin' },
  { id: 'team', to: '/settings?tab=team', icon: Users, role: 'admin' },
  { id: 'license', to: '/settings?tab=license', icon: BadgeCheck, role: 'admin' },
  { id: 'language', to: '/settings?tab=preferences', icon: Languages },
]

/** Rubriques que le rôle de la personne permet d'ouvrir. */
export const allowed = (items: NavItem[]): NavItem[] => items.filter(item => !item.role || can(item.role))

export function isInSection(item: NavItem, path: string): boolean {
  if (item.to === '/') return path === '/'
  return [item.to, ...(item.also ?? [])].some(base => path === base || path.startsWith(`${base}/`))
}

/**
 * Compteurs du menu. Deux natures, jamais mélangées :
 *  - `waiting` : attend une décision. Leur somme est le nombre du bouton « À faire » ;
 *  - `available` : à regarder quand on veut (conseils, tâches ouvertes).
 */
export function useNavCounts() {
  const { inbox } = useInbox()
  return computed<Record<string, { n: number, kind: 'waiting' | 'available' }>>(() => {
    const counts = inbox.value?.counts
    const available = inbox.value?.available
    return {
      chat: { n: counts?.mission ?? 0, kind: 'waiting' },
      approvals: { n: (counts?.approval ?? 0) + (counts?.todo ?? 0) + (counts?.outcome ?? 0), kind: 'waiting' },
      memory: { n: counts?.question ?? 0, kind: 'waiting' },
      tasks: { n: available?.tasks ?? 0, kind: 'available' },
      advisor: { n: available?.advice ?? 0, kind: 'available' },
    }
  })
}
