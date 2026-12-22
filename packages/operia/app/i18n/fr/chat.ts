import type en from '../en/chat'

export default {
  chat: {
    suggestions: [
      'Je veux trouver de nouveaux clients pour mon produit.',
      'Prépare des posts LinkedIn pour cette semaine.',
      'Analyse mes concurrents.',
      'Comment mieux me présenter sur le web ?',
    ],
    contextual: { talking: 'Prépare une relance pour {name}.', contact: 'Prépare un premier contact avec {name}.', goal: 'Comment rattraper l’objectif « {name} » ?' },
    conversations: 'Conversations',
    planProposed: 'Plan proposé : validez-le dans la conversation.',
    working: 'au travail',
    new: 'Nouvelle conversation',
    workflows: 'Modèles de mission',
    emptyTitle: 'Que voulez-vous accomplir ?',
    emptyText: "L'orchestrateur comprend votre demande, prépare un plan et le confie aux agents spécialisés. Rien n'est lancé sans votre accord.",
    planBy: "Plan proposé par l'orchestrateur",
    missionSummary: 'Mission terminée — synthèse',
    thinking: "L'orchestrateur réfléchit…",
    placeholder: "Écrivez à l'orchestrateur…",
    keys: "Entrée pour envoyer, Maj+Entrée pour une nouvelle ligne",
    inputLabel: "Message à l'orchestrateur",
    send: 'Envoyer',
    steps: 'Étapes',
    preparePlan: 'Préparer le plan',
  },
} satisfies typeof en
