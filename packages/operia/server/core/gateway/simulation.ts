import type { Block, ChatRequest, ChatResponse } from './types'

// Fournisseur « Simulation » : aucune clé, aucun appel réseau, aucun coût.
// Il rejoue des scénarios déterministes pour que tout le circuit (plan, délégation,
// validations, journal) soit utilisable et testable hors ligne. Les contenus
// produits sont des gabarits clairement signalés, pas des analyses.

const NOTICE = "> **Mode simulation** — aucun modèle IA n'a été appelé. Ce contenu est un gabarit de démonstration. Ajoutez une clé API dans **Réglages → Modèles** pour obtenir un vrai travail d'analyse."

let seq = 0
const call = (name: string, input: Record<string, any>): Block => ({ type: 'tool_use', id: `sim_${Date.now()}_${++seq}`, name, input })
const text = (value: string): Block => ({ type: 'text', text: value })

function lastUserText(req: ChatRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const message = req.messages[i]!
    if (message.role !== 'user') continue
    const found = message.content.filter(b => b.type === 'text').map(b => (b as any).text).join('\n')
    if (found) return found
  }
  return ''
}

function calledTools(req: ChatRequest): string[] {
  return req.messages
    .filter(m => m.role === 'assistant')
    .flatMap(m => m.content.filter(b => b.type === 'tool_use').map(b => (b as any).name as string))
}

function firstClause(value: string, max = 60): string {
  const clause = value.split(/[.\n;:!?]/)[0]?.trim() ?? ''
  return (clause || value.trim()).slice(0, max)
}

export async function simulationChat(req: ChatRequest): Promise<ChatResponse> {
  const meta = req.meta ?? {}
  const purpose: string = meta.purpose ?? 'agent.step'
  const business = meta.business ?? { name: 'Votre entreprise', activity: '' }
  const agents: { slug: string, name: string }[] = meta.agents ?? []
  const has = (name: string) => Boolean(req.tools?.some(t => t.name === name))
  const done = calledTools(req)
  const first = done.length === 0
  const user: string = meta.task ?? lastUserText(req)
  const pick = (...slugs: string[]) => slugs.find(s => agents.some(a => a.slug === s))

  let content: Block[] = []

  switch (purpose) {
    case 'discovery.extract': {
      if (first && has('knowledge_save')) {
        content = [call('knowledge_save', {
          summary: `${business.name} — ${business.activity || 'activité à préciser'}`.slice(0, 400),
          docs: {
            identity: `## Positionnement (à compléter)\n${business.activity || 'Activité non décrite.'}\n\n${NOTICE}`,
          },
          entities: business.activity
            ? [{ type: 'product', name: business.name, summary: business.activity.slice(0, 240), data: {} }]
            : [],
          relations: [],
          questions: [
            { topic: 'customers', priority: 1, question: 'Qui sont vos clients cibles (type, taille, secteur, problème à résoudre) ?', why: 'Aucun segment de clientèle trouvé dans les sources.' },
            { topic: 'market', priority: 1, question: 'Quels sont vos principaux concurrents ou alternatives ?', why: 'Aucun concurrent identifié dans les sources.' },
            { topic: 'offer', priority: 1, question: 'Quel est votre modèle tarifaire ?', why: 'Les tarifs ne figurent pas dans les sources analysées.' },
            { topic: 'market', priority: 2, question: 'Quels sont vos avantages par rapport aux solutions concurrentes ?', why: 'La différenciation est nécessaire aux contenus et à la prospection.' },
          ],
        })]
      }
      else {
        content = [text('Extraction terminée (simulation) : résumé, première entité et questions ciblées enregistrés.')]
      }
      break
    }

    case 'memory.integrate': {
      if (first && has('memory_write')) {
        const topic: string = meta.topic ?? 'identity'
        const answer: string = meta.answer ?? user
        content = [call('memory_write', { section: topic, mode: 'append', content: `### ${meta.question ?? 'Précision'}\n${answer}`, reason: "Réponse de l'utilisateur" })]
        const type = ({ customers: 'segment', market: 'competitor', offer: 'offer', goals: 'goal', resources: 'tool' } as Record<string, string>)[topic]
        if (type && has('entity_save') && answer.trim()) {
          content.push(call('entity_save', { type, name: firstClause(answer), summary: answer.slice(0, 300) }))
        }
      }
      else {
        content = [text('Réponse intégrée à la mémoire.')]
      }
      break
    }

    case 'orchestrator.turn': {
      if (!first) {
        content = [text(done.includes('mission_propose')
          ? "Je vous propose le plan ci-dessus. Validez-le pour lancer les agents, ou dites-moi ce qu'il faut ajuster."
          : "C'est noté et enregistré dans la mémoire du business.")]
        break
      }
      const q = user.toLowerCase()
      const step = (agent: string | undefined, title: string, task: string, why: string, skill?: string) =>
        agent ? [{ agent, title, task, why, ...(skill ? { skill } : {}), expected: 'Livrable Markdown structuré.' }] : []
      let mission: Record<string, any> | null = null

      if (/client|prospect|lead|acquisition|vend/.test(q)) {
        mission = {
          title: 'Acquisition de nouveaux clients',
          objective: user,
          rationale: "Plan en entonnoir : clarifier l'offre, cibler le marché, qualifier des prospects, puis préparer l'approche.",
          deliverables: ["Rapport d'opportunités", 'Liste de prospects qualifiés', "Stratégie d'approche", 'Contenus commerciaux'],
          steps: [
            ...step(pick('product-strategist'), "Clarifier l'offre et ses avantages", 'Synthétiser le produit, ses bénéfices et son positionnement pour la prospection.', 'Connaît le produit et son positionnement.', 'positioning'),
            ...step(pick('market-analyst'), 'Identifier les secteurs porteurs', "Lister les secteurs et types d'entreprises susceptibles d'avoir besoin de l'offre.", 'Spécialiste du marché et des concurrents.', 'market-analysis'),
            ...step(pick('lead-researcher'), 'Rechercher et qualifier des prospects', 'Identifier des prospects correspondant aux segments cibles et les qualifier.', 'Responsable de la recherche de leads.', 'prospect-research'),
            ...step(pick('social-media-manager', 'content-strategist'), "Préparer les contenus d'approche", 'Rédiger les messages et contenus adaptés aux prospects identifiés, et les soumettre à validation.', 'Rédige les contenus commerciaux et les soumet à validation.', 'linkedin-post'),
          ],
        }
      }
      else if (/post|contenu|linkedin|reddit|publication|réseau|reseau/.test(q)) {
        mission = {
          title: 'Contenus pour les réseaux sociaux',
          objective: user,
          rationale: 'Un angle éditorial clair, puis des brouillons soumis à votre validation avant toute publication.',
          deliverables: ['Ligne éditoriale', 'Brouillons de publications à valider'],
          steps: [
            ...step(pick('content-strategist'), 'Définir les angles éditoriaux', 'Proposer 3 angles de contenu alignés sur le positionnement.', 'Responsable de la stratégie de contenu.', 'content-strategy'),
            ...step(pick('social-media-manager', 'content-strategist'), 'Rédiger les publications', 'Rédiger les brouillons et les soumettre à validation.', 'Rédige pour chaque réseau en respectant ses codes.', 'linkedin-post'),
          ],
        }
      }
      else if (/concurren|marché|marche|market/.test(q)) {
        mission = {
          title: 'Analyse du marché et des concurrents',
          objective: user,
          rationale: 'Cartographier les alternatives avant de préciser la différenciation.',
          deliverables: ['Carte des concurrents', 'Axes de différenciation'],
          steps: [
            ...step(pick('market-analyst'), 'Cartographier les concurrents', 'Identifier les concurrents et comparer offres et tarifs.', 'Spécialiste du marché.', 'competitor-analysis'),
            ...step(pick('product-strategist'), 'Préciser la différenciation', "Formuler les avantages concurrentiels à partir de l'analyse.", 'Garant du positionnement.', 'positioning'),
          ],
        }
      }
      else if (/roadmap|plan|priorit|objectif|étape|etape/.test(q)) {
        mission = {
          title: 'Plan de travail et roadmap',
          objective: user,
          rationale: 'Partir des objectifs pour ordonner les actions par horizon.',
          deliverables: ['Roadmap priorisé', 'Tâches assignées'],
          steps: [
            ...step(pick('planner'), 'Construire le roadmap', 'Décliner les objectifs en chantiers, jalons et tâches priorisées.', 'Responsable de la planification.', 'roadmap-planning'),
          ],
        }
      }

      if (mission && mission.steps.length && has('mission_propose')) {
        content = [call('mission_propose', mission)]
      }
      else if (user.length > 60 && !user.includes('?') && has('memory_write')) {
        content = [call('memory_write', { section: 'results', mode: 'append', content: `### Note de l'utilisateur\n${user}`, reason: 'Information communiquée dans la conversation' })]
      }
      else {
        content = [text(`Je suis l'orchestrateur de **${business.name}**.\n\n${NOTICE}\n\nEn simulation, je sais déjà dérouler le circuit complet. Essayez par exemple :\n- « Je veux trouver de nouveaux clients »\n- « Prépare des posts LinkedIn »\n- « Analyse mes concurrents »\n- « Construis mon roadmap »`)]
      }
      break
    }

    case 'mission.consolidate': {
      const tasks: { id: string, title: string }[] = meta.tasks ?? []
      if (first && has('step_review') && tasks.length) {
        content = tasks.map(t => call('step_review', { task_id: t.id, score: 4, comment: 'Livrable conforme au gabarit de simulation.' }))
      }
      else {
        content = [text(`## Synthèse de la mission\n\n${NOTICE}\n\n${tasks.map(t => `- **${t.title}** — livrable disponible.`).join('\n')}\n\n### Prochaines étapes suggérées\n1. Relire les livrables dans le centre d'activité.\n2. Traiter les éléments en attente dans **Validations**.\n3. Configurer un fournisseur LLM pour remplacer ces gabarits par un vrai travail.`)]
      }
      break
    }

    case 'onboarding.activate': {
      if (first && has('activation_save')) {
        content = [call('activation_save', {
          goals: [
            { name: 'Clarifier le positionnement', metric: 'Proposition de valeur validée', target: '1 page', deadline: '30 jours' },
            { name: 'Obtenir les premiers prospects qualifiés', metric: 'Prospects qualifiés', target: '20', deadline: '60 jours' },
            { name: 'Installer une présence régulière', metric: 'Publications par semaine', target: '2', deadline: '90 jours' },
          ],
          roadmap: [
            { title: 'Compléter le contexte du business', description: "Répondre aux questions ouvertes de l'orchestrateur.", horizon: 'now', agent: '', priority: 1 },
            { title: 'Formaliser le positionnement', description: 'Proposition de valeur, cibles, différenciation.', horizon: 'now', agent: pick('product-strategist') ?? '', skill: 'positioning', priority: 1 },
            { title: 'Cartographier les concurrents', description: 'Offres, tarifs, forces et faiblesses.', horizon: 'now', agent: pick('market-analyst') ?? '', skill: 'competitor-analysis', priority: 2 },
            { title: 'Définir la ligne éditoriale', description: 'Angles, formats, rythme de publication.', horizon: 'next', agent: pick('content-strategist') ?? '', skill: 'content-strategy', priority: 2 },
            { title: 'Lancer la recherche de prospects', description: 'Première liste qualifiée sur le segment prioritaire.', horizon: 'next', agent: pick('lead-researcher') ?? '', skill: 'prospect-research', priority: 2 },
            { title: 'Mettre en place le suivi des résultats', description: 'Indicateurs et rapport hebdomadaire.', horizon: 'later', agent: pick('reporting-analyst', 'planner') ?? '', skill: 'weekly-report', priority: 3 },
          ],
        })]
      }
      else {
        content = [text('Objectifs et roadmap initiaux proposés (simulation).')]
      }
      break
    }

    case 'advisor.review': {
      if (first && has('insight_suggest')) {
        content = [call('insight_suggest', {
          kind: 'opportunity', priority: 2,
          title: 'Passer du mode simulation à un vrai modèle',
          detail: "La revue stratégique nécessite un modèle IA. Les conseils déterministes (informations manquantes, validations en attente, coûts) restent actifs.",
          why: 'Aucun fournisseur LLM réel n’est configuré.',
        })]
      }
      else {
        content = [text('Revue terminée (simulation).')]
      }
      break
    }

    case 'agent.improve': {
      if (first && has('agent_revision_save')) {
        content = [call('agent_revision_save', {
          instructions: `${meta.instructions ?? ''}\n\n## Ajustements issus des retours (simulation)\n- Tenir compte des remarques : ${(meta.feedback ?? 'retours utilisateur').slice(0, 300)}`,
          reason: 'Révision simulée à partir des retours enregistrés.',
        })]
      }
      else {
        content = [text('Révision proposée.')]
      }
      break
    }

    default: {
      // Étape de mission exécutée par un agent spécialisé.
      const agent: string = meta.agent ?? ''
      const skill: string = meta.skill ?? ''
      const task: string = meta.task ?? user
      if (first) {
        if (has('submit_for_approval') && /post|content|social|email|outreach/.test(`${agent} ${skill}`) && !/strategy/.test(skill)) {
          content.push(call('submit_for_approval', {
            type: 'publication',
            channel: skill.includes('reddit') ? 'Reddit' : 'LinkedIn',
            title: `Publication — ${business.name}`,
            summary: 'Brouillon de publication (gabarit de simulation).',
            content: `[Brouillon simulé]\n\nLe problème que nous voyons chez nos clients : …\n\nCe que ${business.name} change concrètement : …\n\nUn exemple en chiffres : …\n\n👉 Question ouverte pour lancer la discussion.`,
            checks: ['Ton conforme aux règles de communication', 'Aucune promesse chiffrée non vérifiée', 'Appel à la discussion plutôt que promotion directe'],
          }))
        }
        else if (has('entity_save') && /lead|prospect/.test(`${agent} ${skill}`)) {
          content.push(call('entity_save', { type: 'prospect', name: 'Exemple SARL (simulé)', summary: 'Prospect fictif généré par le mode simulation.', data: { score: 70, statut: 'à qualifier' } }))
        }
        else if (has('entity_save') && /competitor/.test(skill)) {
          content.push(call('entity_save', { type: 'competitor', name: 'Concurrent type (simulé)', summary: 'Concurrent fictif généré par le mode simulation.' }))
        }
      }
      if (!content.length) {
        content = [text(`## ${meta.title ?? 'Livrable'}\n\n${NOTICE}\n\n**Tâche reçue :** ${task.slice(0, 500)}\n\n### Ce que l'agent produirait\n- Une analyse fondée sur la mémoire du business (${business.name}).\n- Des recommandations priorisées et justifiées.\n- Les hypothèses et informations manquantes clairement signalées.\n\n### Prochaines étapes\n1. Valider ou corriger ce livrable.\n2. Compléter les informations manquantes dans la mémoire.`)]
      }
    }
  }

  const inputChars = req.system.length + req.messages.reduce((sum, m) => sum + JSON.stringify(m.content).length, 0)
  const outputChars = JSON.stringify(content).length
  return {
    content,
    stop: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end',
    model: 'simulation',
    usage: { input: Math.ceil(inputChars / 4), output: Math.ceil(outputChars / 4), cacheRead: 0, cacheWrite: 0 },
  }
}
