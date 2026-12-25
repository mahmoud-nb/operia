// Réponses des clients à qui un contenu a été envoyé (voir server/core/reviews.ts).

export interface Review {
  linkId: string
  recipient: string
  /** Le lien est encore ouvert : une réponse peut arriver ou changer. */
  open: boolean
  seen: boolean
  answer: '' | 'approved' | 'changes'
  comment: string
  /** Texte exact que le client avait lu en répondant. */
  content: string
  answeredAt: string | null
  /** Le texte a été modifié depuis sa réponse. */
  changed: boolean
  /** Réponse saisie sur l'ordinateur d'Operia, pas par le client lui-même. */
  local: boolean
}

export function reviewBadge(review: Review): { key: string, tone: Tone } {
  if (review.answer === 'approved') return review.changed ? { key: 'changed', tone: 'amber' } : { key: 'approved', tone: 'green' }
  if (review.answer === 'changes') return { key: 'changes', tone: 'amber' }
  return review.seen ? { key: 'opened', tone: 'blue' } : { key: 'sent', tone: 'blue' }
}
