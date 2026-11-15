import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({ gfm: true, breaks: true })

/** Markdown → HTML assaini (les livrables d'agents peuvent contenir du contenu web). */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source ?? '', { async: false }) as string
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] })
}

export function formatDate(value: string | Date | null | undefined, withTime = true): string {
  if (!value) return '—'
  const date = new Date(value)
  return date.toLocaleString('fr-FR', withTime
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Jour et mois, avec l'année seulement si ce n'est pas l'année en cours : « 30 nov. ». */
export function formatDay(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

export function timeAgo(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000)
  if (seconds < 60) return "à l'instant"
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`
  if (seconds < 86_400) return `il y a ${Math.floor(seconds / 3600)} h`
  if (seconds < 7 * 86_400) return `il y a ${Math.floor(seconds / 86_400)} j`
  return formatDate(value, false)
}

export function formatCost(value: number | null | undefined): string {
  const cost = value ?? 0
  if (cost === 0) return '0 $'
  if (cost < 0.01) return '< 0,01 $'
  return `${cost.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`
}

export function formatTokens(value: number | null | undefined): string {
  const tokens = value ?? 0
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  if (tokens >= 1000) return `${(tokens / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k`
  return String(tokens)
}

export function formatDuration(ms: number | null | undefined): string {
  const value = ms ?? 0
  if (value < 1000) return `${value} ms`
  if (value < 60_000) return `${(value / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`
  return `${Math.floor(value / 60_000)} min ${Math.round((value % 60_000) / 1000)} s`
}

export const STATUS_LABELS: Record<string, { label: string, tone: 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'violet' }> = {
  // missions & tâches
  proposed: { label: 'À valider', tone: 'amber' },
  approved: { label: 'Validé', tone: 'blue' },
  running: { label: 'En cours', tone: 'blue' },
  done: { label: 'Terminé', tone: 'green' },
  failed: { label: 'Échec', tone: 'red' },
  cancelled: { label: 'Annulé', tone: 'gray' },
  todo: { label: 'À faire', tone: 'gray' },
  in_progress: { label: 'En cours', tone: 'blue' },
  review: { label: 'À relire', tone: 'amber' },
  // validations
  pending: { label: 'En attente', tone: 'amber' },
  rejected: { label: 'Refusé', tone: 'red' },
  executed: { label: 'Exécuté', tone: 'green' },
  done_manually: { label: 'Réalisé', tone: 'green' },
  // conseils
  new: { label: 'Nouveau', tone: 'blue' },
  accepted: { label: 'Pris en compte', tone: 'green' },
  dismissed: { label: 'Écarté', tone: 'gray' },
  // sources
  scanned: { label: 'Analysée', tone: 'green' },
  // business
  draft: { label: 'Brouillon', tone: 'gray' },
  discovery: { label: 'Découverte', tone: 'amber' },
  validation: { label: 'Validation', tone: 'amber' },
  configuration: { label: 'Configuration', tone: 'amber' },
  active: { label: 'Actif', tone: 'green' },
  // connecteurs
  available: { label: 'Disponible', tone: 'gray' },
  connected: { label: 'Connecté', tone: 'green' },
  error: { label: 'Erreur', tone: 'red' },
}

export const PURPOSE_LABELS: Record<string, string> = {
  'agent.step': 'Étape de mission',
  'orchestrator.turn': 'Conversation',
  'mission.consolidate': 'Synthèse et contrôle qualité',
  'discovery.extract': 'Extraction de connaissance',
  'memory.integrate': "Intégration d'une réponse",
  'onboarding.activate': 'Objectifs et roadmap',
  'advisor.review': 'Revue stratégique',
  'agent.improve': "Révision d'un agent",
}

export const EVENT_LABELS: Record<string, string> = {
  'mission.proposed': 'Mission proposée',
  'mission.approved': 'Mission validée',
  'mission.started': 'Mission démarrée',
  'mission.completed': 'Mission terminée',
  'mission.failed': 'Mission en échec',
  'mission.cancelled': 'Mission annulée',
  'task.started': 'Étape démarrée',
  'task.completed': 'Tâche terminée',
  'task.failed': 'Étape en échec',
  'task.created': 'Tâche créée',
  'approval.requested': 'Validation demandée',
  'approval.approved': 'Validé',
  'approval.rejected': 'Refusé',
  'approval.completed': 'Action réalisée',
  'approval.failed': 'Exécution en échec',
  'hook.triggered': 'Hook déclenché',
  'business.initialized': 'Business créé',
  'business.activated': 'Business activé',
  'business.updated': 'Identité mise à jour',
  'knowledge.extracted': 'Connaissance extraite',
  'memory.updated': 'Mémoire mise à jour',
  'entity.created': 'Entité ajoutée',
  'entity.updated': 'Entité modifiée',
  'entity.deleted': 'Entité supprimée',
  'product.added': 'Produit ajouté',
  'prospect.discovered': 'Prospect découvert',
  'competitor.identified': 'Concurrent identifié',
  'agent.updated': 'Agent modifié',
  'agent.created': 'Agent créé',
  'run.started': 'Exécution démarrée',
  'run.finished': 'Exécution terminée',
  'run.rated': 'Livrable noté',
  'source.added': 'Source ajoutée',
  'source.scanned': 'Source analysée',
  'source.failed': 'Source inaccessible',
  'question.asked': 'Question posée',
  'question.answered': 'Question traitée',
  'decision.recorded': 'Décision consignée',
  'insight.created': 'Conseil proposé',
  'insights.updated': 'Conseils mis à jour',
  'context.incomplete': 'Contexte incomplet',
  'context.complete': 'Contexte complet',
  'roadmap.updated': 'Roadmap actualisé',
  'chat.message': 'Message',
  'claude.imported': 'Import Claude Code',
  'agents.configured': 'Agents configurés',
}
