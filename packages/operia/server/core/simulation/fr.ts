import type { Pack, Profile } from './types'

// Simulation : textes en français. Voir types.ts pour le rôle de chaque entrée.

const low = (value: string) => (/^\p{Lu}{2}/u.test(value) ? value : value.charAt(0).toLowerCase() + value.slice(1))
const up = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const all = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} et ${items.at(-1)}` : items[0] ?? '')
const lows = (items: string[]) => all(items.map(low))
const near = (p: Profile) => (p.place ? ` à ${p.place}` : '')
const pains = (p: Profile) => fr.sectors[p.sector].pains
const STAGES: Record<string, string> = { new: 'nouveau', contacted: 'contacté', discussion: 'en discussion', customer: 'client', lost: 'perdu' }
const STATUS: Record<string, string> = { achieved: 'atteint', on_track: 'dans les temps', behind: 'en retard', late: 'échéance dépassée', no_target: 'sans cible', unmeasured: 'non mesuré' }
const goalLine = (g: Profile['goals'][number]) => `- **${g.name}** : ${g.target ? `${g.current ?? 0} sur ${g.target}, ` : ''}${STATUS[g.status] ?? g.status}`
const byStage = (p: Profile, stage: string) => p.prospects.filter(x => x.stage === stage)
const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** Priorités du moment, de la plus urgente à la moins urgente, avec le lien pour agir. */
function priorities(p: Profile): string[] {
  const hot = byStage(p, 'new').filter(x => (x.score ?? 0) >= 70)
  const open = byStage(p, 'discussion')
  const late = p.goals.find(g => ['behind', 'late'].includes(g.status))
  const task = p.openTasks[0]
  return [
    p.pendingApprovals.length ? `**Décider de ce qui attend votre accord** : ${count(p.pendingApprovals.length, 'élément', 'éléments')}, à commencer par « ${p.pendingApprovals[0]} ». [Ouvrir « Valider et publier »](/approvals)` : '',
    open.length ? `**Conclure avec ${open[0]!.name}**, déjà en discussion. [Voir vos clients](/pipeline)` : '',
    hot.length ? `**Contacter ${hot[0]!.name}** (score ${hot[0]!.score}) : c’est votre prospect le plus prometteur. Dites-moi « Prépare une prise de contact ».` : '',
    late ? `**Rattraper l’objectif « ${late.name} »**, en retard sur son échéance.` : '',
    task ? `**Avancer sur « ${task.title} »**${task.agent ? ', qu’un agent peut faire pour vous' : ''}. [Ouvrir le plan d’action](/tasks)` : '',
    p.openQuestions.length ? `**Répondre à une question** : « ${p.openQuestions[0]} » [Répondre](/memory)` : '',
    !p.prospects.length ? '**Trouver des prospects** : demandez-moi « Trouve-moi de nouveaux clients ».' : '',
    !p.results.posts ? '**Prendre la parole** : demandez-moi « Prépare des posts LinkedIn ».' : '',
  ].filter(Boolean)
}

export const fr: Pack = {
  sectors: {
    food: {
      segments: ['Restaurants indépendants', 'Hôtels et maisons d’hôtes', 'Bureaux et espaces de travail'],
      pains: ['des livraisons irrégulières qui désorganisent le service', 'une qualité qui varie d’un jour à l’autre', 'des commandes à passer par téléphone, tôt le matin'],
      rivals: ['Grossistes alimentaires', 'Fabricants industriels', 'Artisans du quartier'],
      offer: 'Livraison quotidienne sur abonnement', price: '320 € par mois', edge: 'des produits faits le jour même et livrés avant le service', tools: 'Caisse, tableur de commandes, WhatsApp, Instagram',
    },
    hospitality: {
      segments: ['Voyageurs d’affaires', 'Couples en week-end', 'Entreprises qui organisent des séminaires'],
      pains: ['des réservations qui passent par des plateformes coûteuses', 'une offre difficile à comparer avant de réserver', 'un accueil impersonnel'],
      rivals: ['Chaînes nationales', 'Plateformes de réservation', 'Établissements voisins'],
      offer: 'Formule séjour en réservation directe', price: '145 € par nuit', edge: 'un accueil personnel et le meilleur tarif en réservation directe', tools: 'Logiciel de réservation, Google Business, Instagram',
    },
    retail: {
      segments: ['Clients réguliers du quartier', 'Acheteurs en ligne de 25 à 45 ans', 'Entreprises qui offrent des cadeaux'],
      pains: ['un choix trop large et peu de conseils', 'des délais de livraison flous', 'des produits sans origine claire'],
      rivals: ['Grandes places de marché', 'Enseignes nationales', 'Boutiques spécialisées'],
      offer: 'Sélection du mois livrée à domicile', price: '39 € par mois', edge: 'une sélection courte, expliquée et livrée en 48 heures', tools: 'Boutique en ligne, solution d’emailing, Instagram',
    },
    wellness: {
      segments: ['Actifs de 30 à 55 ans', 'Sportifs réguliers', 'Entreprises qui soignent la qualité de vie au travail'],
      pains: ['des rendez-vous difficiles à trouver', 'un suivi qui s’arrête après la séance', 'des tarifs découverts au dernier moment'],
      rivals: ['Franchises', 'Praticiens indépendants', 'Applications mobiles'],
      offer: 'Forfait de suivi personnalisé', price: '89 € par mois', edge: 'un suivi personnel entre les séances et des créneaux le soir', tools: 'Agenda en ligne, Google Business, Instagram',
    },
    trades: {
      segments: ['Propriétaires qui rénovent', 'Syndics de copropriété', 'Commerces et bureaux'],
      pains: ['des devis qui se font attendre', 'des chantiers qui débordent', 'personne pour répondre après les travaux'],
      rivals: ['Réseaux nationaux', 'Artisans indépendants', 'Plateformes de mise en relation'],
      offer: 'Contrat d’entretien annuel', price: '490 € par an', edge: 'un devis sous 48 heures et un seul interlocuteur du début à la fin', tools: 'Logiciel de devis, agenda partagé, Google Business',
    },
    software: {
      segments: ['Éditeurs de sites à fort trafic', 'E-commerçants de 10 à 200 salariés', 'Agences web'],
      pains: ['une facture qui grimpe avec le trafic', 'des outils que l’équipe ne maîtrise plus', 'des pages lentes qui font fuir les visiteurs'],
      rivals: ['Suites cloud internationales', 'Solutions open source', 'Développements internes'],
      offer: 'Abonnement Équipe', price: '49 € par mois', edge: 'un prix prévisible et une mise en service en une journée', tools: 'GitHub, Slack, outil de support, LinkedIn',
    },
    agency: {
      segments: ['PME en croissance', 'Commerces qui se lancent en ligne', 'Associations et collectivités'],
      pains: ['un projet qui s’étire sans résultat mesurable', 'une image qui ne reflète plus l’entreprise', 'trop de prestataires à coordonner'],
      rivals: ['Grandes agences', 'Freelances', 'Équipes internes'],
      offer: 'Refonte en six semaines', price: '4 800 €', edge: 'une petite équipe senior et un calendrier tenu', tools: 'Figma, Notion, LinkedIn, tableur de suivi',
    },
    consulting: {
      segments: ['PME de 20 à 200 salariés', 'Dirigeants qui reprennent une entreprise', 'Équipes en réorganisation'],
      pains: ['des décisions qui traînent faute de chiffres', 'des équipes qui avancent chacune de leur côté', 'des rapports qui restent dans un tiroir'],
      rivals: ['Grands cabinets', 'Consultants indépendants', 'Logiciels de pilotage'],
      offer: 'Diagnostic en cinq jours', price: '4 500 €', edge: 'un plan d’action applicable dès la première semaine', tools: 'Tableur, visioconférence, LinkedIn, facturation en ligne',
    },
    generic: {
      segments: ['Petites entreprises de la région', 'Indépendants', 'Particuliers recommandés par des clients'],
      pains: ['un manque de temps pour comparer les offres', 'des prestataires difficiles à joindre', 'des prix peu lisibles'],
      rivals: ['Acteurs nationaux', 'Indépendants', 'Solutions faites maison'],
      offer: 'Offre découverte', price: '290 €', edge: 'une réponse sous 24 heures et un prix annoncé d’avance', tools: 'Tableur, email, LinkedIn',
    },
  },
  orgs: [
    { match: /restaurant|table|brasserie|bistrot|traiteur/i, forms: ['Restaurant {n}', 'Bistrot {n}', 'Brasserie {n}'] },
    { match: /hôtel|hotel|hôte|gîte|séjour|voyage/i, forms: ['Hôtel {n}', 'Maison {n}', 'Résidence {n}'] },
    { match: /agence|studio|freelance/i, forms: ['Agence {n}', 'Studio {n}', 'Atelier {n}'] },
    { match: /éditeur|média|presse|site|saas|start|logiciel|développeur/i, forms: ['{n} Média', '{n} Labs', '{n} Digital'] },
    { match: /commer|boutique|magasin|retail|détaill/i, forms: ['Boutique {n}', 'Comptoir {n}', 'Maison {n}'] },
    { match: /école|formation|universit/i, forms: ['École {n}', 'Institut {n}', 'Campus {n}'] },
    { match: /clinique|santé|médical|cabinet/i, forms: ['Clinique {n}', 'Cabinet {n}', 'Centre {n}'] },
    { match: /collectivit|mairie|association|copropri|syndic/i, forms: ['Association {n}', 'Syndic {n}', 'Collectif {n}'] },
    { match: /industri|usine|fabri|bâtiment/i, forms: ['Ateliers {n}', '{n} Industrie', 'Établissements {n}'] },
  ],
  defaultOrgs: ['{n} & Associés', 'Groupe {n}', 'Maison {n}', '{n} Services'],
  names: ['Belleval', 'Montclair', 'Verlanne', 'Arcadie', 'Rivagel', 'Orfane', 'Miradel', 'Castelnor', 'Lumérone', 'Tavernay', 'Solane', 'Brévaux', 'Quintal', 'Marsanne', 'Fontclaire', 'Oriel'],
  sizes: ['8 personnes', '15 personnes', '25 personnes', '40 personnes', '80 personnes'],
  contacts: ['la direction', 'le responsable des achats', 'le gérant', 'la responsable des opérations'],
  footer: '*Simulation : les entreprises, les chiffres et les réactions cités ici sont fictifs. Connectez un modèle d’IA dans [Réglages](/settings) pour un travail réel.*',
  assumedNote: items => `> **À confirmer** : faute d’information dans la mémoire, ce travail s’appuie sur des exemples de votre secteur pour ${all(items)}. [Compléter « Mon entreprise »](/memory)`,
  assumedLabels: { segments: 'les clients visés', competitors: 'les concurrents', edge: 'vos avantages', price: 'les tarifs' },
  checks: ['Ton conforme à vos règles de communication', 'Aucun chiffre de résultat avancé sans preuve', 'Un seul appel à l’action'],

  extract: (p, facts) => ({
    summary: `${p.name} : ${p.activity ? low(p.activity.replace(/[.\s]+$/, '')) : 'activité à préciser'}.${facts.segments.length ? ` Clients visés d’après votre description : ${lows(facts.segments)}.` : ''}${p.place ? ` Zone d’activité : ${p.place}.` : ''}`,
    identity: `## Ce que fait ${p.name}\n${p.activity || 'Activité à préciser.'}\n\n## Première lecture\n- **Métier** : ${p.activity ? low(p.activity.split(/[.,;]/)[0]!) : 'à préciser'}\n- **Clientèle** : ${facts.segments.length ? lows(facts.segments) : 'à préciser'}\n- **Vente** : ${p.b2b ? 'principalement à des professionnels' : 'principalement à des particuliers'}${p.place ? `\n- **Zone** : ${p.place}` : ''}`,
    offer: facts.prices.length ? `## Tarifs relevés dans vos sources\n${facts.prices.map(price => `- ${price}`).join('\n')}` : '',
    customers: facts.segments.length ? `## Clients cités dans votre description\n${facts.segments.map(s => `- ${s}`).join('\n')}` : '',
    segmentSummary: name => `Cible citée dans la description de l’activité : ${low(name)}${near(p)}.`,
    priceName: 'Tarif relevé',
    done: 'Vos sources sont analysées : résumé, premières fiches et questions ciblées sont enregistrés.',
  }),
  questions: (p) => {
    const s = fr.sectors[p.sector]
    return {
      customers: { question: 'Qui sont vos clients cibles (type, taille, secteur, problème à résoudre) ?', why: 'Je n’ai pas trouvé à qui vous vendez : c’est ce qui oriente les contenus et la prospection.', answer: `${all(s.segments)}${near(p)}. Leur problème principal : ${s.pains[0]}.` },
      competitors: { question: 'Quels sont vos principaux concurrents ou alternatives ?', why: 'Connaître les alternatives permet de dire clairement pourquoi vous choisir.', answer: `${all(s.rivals)}.` },
      pricing: { question: 'Quel est votre modèle tarifaire ?', why: 'Les tarifs ne figurent pas dans les sources analysées.', answer: `${s.offer} : ${s.price}.` },
      edge: { question: 'Quels sont vos avantages par rapport aux solutions concurrentes ?', why: 'Vos avantages nourrissent chaque message : contenus, emails, page d’accueil.', answer: `${up(s.edge)}.` },
      goals: { question: 'Quel résultat voulez-vous atteindre dans les trois prochains mois ?', why: 'Un objectif chiffré permet d’ordonner le plan de travail.', answer: p.b2b ? 'Signer 3 nouveaux clients en 90 jours.' : 'Gagner 50 nouveaux clients en 90 jours.' },
    }
  },
  answerFor: (p, topic) => {
    const s = fr.sectors[p.sector]
    if (topic === 'resources') return `${s.tools}.`
    if (topic === 'processes') return 'Une demande arrive, nous répondons sous 24 heures avec un devis, puis un seul interlocuteur suit le client jusqu’à la livraison.'
    if (topic === 'offer') return `${s.offer} : ${s.price}.`
    if (topic === 'customers') return `${all(s.segments)}${near(p)}.`
    if (topic === 'market') return `${all(s.rivals)}.`
    if (topic === 'goals') return p.b2b ? 'Signer 3 nouveaux clients en 90 jours.' : 'Gagner 50 nouveaux clients en 90 jours.'
    return `${p.name} se distingue par ${s.edge}.`
  },

  plans: {
    acquisition: (p, request) => ({
      title: 'Trouver de nouveaux clients',
      rationale: `Partir de ce qui vous distingue, choisir la cible la plus accessible${near(p)}, puis prendre contact avec quelques prospects bien choisis plutôt qu’avec une longue liste.`,
      steps: [
        { agent: ['product-strategist'], skill: 'positioning', title: 'Clarifier la promesse', task: `Résumer ce que ${p.name} apporte à ses clients et ce qui le distingue. Demande de départ : ${request}`, why: 'Il connaît votre offre et votre positionnement.', expected: 'Une promesse, trois messages clés et les preuves à réunir.', deliverable: 'Promesse et messages clés' },
        { agent: ['market-analyst'], skill: 'market-analysis', title: 'Choisir la cible prioritaire', task: `Comparer les cibles possibles (${lows(p.segments.slice(0, 3))}) et recommander par laquelle commencer.`, why: 'Il compare les cibles selon leur potentiel et leur accès.', expected: 'Un tableau des cibles classées et une recommandation.', deliverable: 'Cibles classées par priorité' },
        { agent: ['lead-researcher', 'account-analyst'], skill: 'prospect-research', title: 'Trouver et noter des prospects', task: `Identifier des prospects correspondant à la cible prioritaire${near(p)} et les noter selon leur adéquation.`, why: 'Il recherche et qualifie les prospects.', expected: 'Une liste courte de prospects notés, enregistrés dans « Pipeline commercial ».', deliverable: 'Prospects notés dans votre pipeline commercial' },
        { agent: ['prospecting-agent'], skill: 'outreach-email', title: 'Préparer la première prise de contact', task: 'Rédiger un email personnalisé pour chacun des trois meilleurs prospects et les soumettre à validation.', why: 'Il écrit des messages courts et personnalisés.', expected: 'Des emails prêts à relire.', deliverable: 'Des emails de prise de contact à valider' },
        { agent: ['social-media-manager'], skill: 'linkedin-post', title: 'Se rendre visible auprès de cette cible', task: 'Rédiger une publication qui parle du problème de la cible et la soumettre à validation.', why: 'Il adapte vos messages à chaque réseau.', expected: 'Une publication prête à relire.', deliverable: 'Une publication à valider' },
      ],
      missingAgent: 'lead-researcher',
    }),
    content: (p, request) => ({
      title: 'Préparer vos prochaines publications',
      rationale: 'Choisir d’abord des angles utiles à vos clients, puis rédiger. Rien n’est publié sans votre accord.',
      steps: [
        { agent: ['content-strategist'], skill: 'content-strategy', title: 'Choisir les angles', task: `Proposer trois angles de contenu et un calendrier sur deux semaines. Demande de départ : ${request}`, why: 'Il construit votre ligne éditoriale.', expected: 'Trois angles et un calendrier.', deliverable: 'Angles et calendrier de deux semaines' },
        { agent: ['social-media-manager', 'content-strategist'], skill: 'linkedin-post', title: 'Rédiger la publication', task: `Rédiger la première publication pour ${low(p.segments[0]!)} et la soumettre à validation.`, why: 'Il rédige en respectant les codes de chaque réseau.', expected: 'Une publication prête à relire.', deliverable: 'Une publication à valider' },
      ],
    }),
    competitors: p => ({
      title: 'Comparer vos concurrents',
      rationale: 'Voir ce que vos clients comparent réellement, puis en tirer un argument clair.',
      steps: [
        { agent: ['market-analyst'], skill: 'competitor-analysis', title: 'Dresser la carte des concurrents', task: `Comparer ${all(p.competitors.slice(0, 4))} : offre, prix, points forts, points faibles.`, why: 'Il suit le marché et les alternatives.', expected: 'Un tableau comparatif et trois constats.', deliverable: 'Tableau comparatif' },
        { agent: ['product-strategist'], skill: 'positioning', title: 'En tirer un argument', task: 'Formuler ce qui distingue l’offre à partir de la comparaison.', why: 'Il est garant de votre positionnement.', expected: 'Une promesse et trois messages clés.', deliverable: 'Arguments de différenciation' },
      ],
    }),
    roadmap: () => ({
      title: 'Construire votre plan de travail',
      rationale: 'Partir de vos objectifs, garder peu de chantiers, donner une échéance à chacun.',
      steps: [
        { agent: ['planner'], skill: 'roadmap-planning', title: 'Ordonner les priorités', task: 'Décliner les objectifs en tâches courtes, avec un responsable et une échéance.', why: 'Il transforme les objectifs en plan de travail.', expected: 'Un plan sur trois horizons.', deliverable: 'Plan de travail priorisé' },
      ],
    }),
    followup: p => ({
      title: 'Relancer vos prospects',
      rationale: 'Une relance courte et utile, adressée au prospect le plus avancé.',
      steps: [
        { agent: ['account-analyst', 'lead-researcher'], skill: 'account-research', title: 'Faire le point sur le prospect', task: `Résumer la situation de ${p.prospects.find(x => !['customer', 'lost'].includes(x.stage))?.name ?? 'votre meilleur prospect'} et le meilleur angle pour la suite.`, why: 'Il prépare une fiche avant chaque échange.', expected: 'Une fiche et un angle d’approche.', deliverable: 'Fiche prospect' },
        { agent: ['prospecting-agent', 'social-media-manager'], skill: 'outreach-email', title: 'Rédiger la relance', task: 'Rédiger une relance courte et la soumettre à validation.', why: 'Il écrit des messages courts et personnalisés.', expected: 'Un email prêt à relire.', deliverable: 'Une relance à valider' },
      ],
      missingAgent: 'prospecting-agent',
    }),
    presence: () => ({
      title: 'Améliorer votre présence en ligne',
      rationale: 'Vérifier ce que voit un client qui vous cherche, puis corriger le plus visible d’abord.',
      steps: [
        { agent: ['content-strategist'], skill: 'web-presence-audit', title: 'Vérifier votre vitrine', task: 'Passer en revue le site, la fiche d’établissement et les réseaux.', why: 'Il connaît vos messages et vos canaux.', expected: 'Des corrections classées par effort.', deliverable: 'Corrections à faire en premier' },
        { agent: ['seo-specialist'], skill: 'seo-audit', title: 'Travailler les recherches utiles', task: 'Lister les recherches de vos clients et la page à créer pour chacune.', why: 'Il améliore votre visibilité dans les moteurs de recherche.', expected: 'Cinq recherches et les pages correspondantes.', deliverable: 'Recherches à viser' },
      ],
    }),
  },
  planReady: (plan, note) => `J’ai préparé un plan en ${plan.steps} étape${plan.steps > 1 ? 's' : ''} : **${plan.title}**. Vous pouvez l’ajuster, retirer une étape ou demander une pause avant l’une d’elles. Rien ne démarre avant votre accord.${note ? `\n\n${note}` : ''}`,
  missingAgent: role => `À savoir : votre équipe n’a pas d’agent « ${role} ». J’ai adapté le plan ; vous pouvez l’ajouter depuis [Agents](/agents).`,
  chat: {
    intro: p => `Je suis l’orchestrateur de **${p.name}**. Dites-moi ce que vous voulez obtenir, je propose un plan et les agents s’en chargent après votre accord.\n\nPar exemple :\n- « Trouve-moi de nouveaux clients »\n- « Prépare des posts LinkedIn »\n- « Compare mes concurrents »\n- « Sur quoi me concentrer cette semaine ? »`,
    noted: 'C’est noté : je l’ai ajouté à la mémoire de votre business, tous les agents en tiendront compte.',
    noteHeading: 'Note de l’utilisateur',
    noteReason: 'Information donnée dans la conversation',
    status: (p) => {
      const r = p.results
      return [
        `### Où en est ${p.name}`,
        p.prospects.length
          ? `**Prospects** : ${(['new', 'contacted', 'discussion', 'customer'] as const).map(s => `${STAGES[s]} : ${byStage(p, s).length}`).join(' · ')}.`
          : '**Prospects** : aucun pour l’instant. Demandez-moi « Trouve-moi de nouveaux clients » pour commencer.',
        r.posts || r.emails
          ? `**Résultats mesurés** : ${[r.posts ? `${count(r.posts, 'publication', 'publications')}, ${r.interactions} interactions` : '', r.emails ? `${count(r.emails, 'email', 'emails')}, ${count(r.replies, 'réponse', 'réponses')}, ${r.meetings} rendez-vous` : ''].filter(Boolean).join(' ; ')}.`
          : '**Résultats** : aucun résultat mesuré pour l’instant.',
        p.goals.length ? `**Objectifs**\n${p.goals.map(goalLine).join('\n')}` : '',
        priorities(p).length ? `### Ce que je ferais maintenant\n${priorities(p).slice(0, 2).map((x, i) => `${i + 1}. ${x}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n')
    },
    next: (p) => {
      const list = priorities(p).slice(0, 3)
      return list.length ? `### Vos priorités\n${list.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nCommencez par la première : c’est celle qui débloque le reste.` : 'Tout est à jour. C’est le bon moment pour préparer la suite : « Trouve-moi de nouveaux clients » ou « Prépare des posts LinkedIn ».'
    },
    prospects: (p) => {
      const active = p.prospects.filter(x => !['customer', 'lost'].includes(x.stage))
      if (!active.length) return 'Vous n’avez aucun prospect actif. Demandez-moi « Trouve-moi de nouveaux clients » : je propose un plan, vous le validez.'
      return `### Vos prospects actifs\n\n| Prospect | Étape | Score | À faire |\n|---|---|---|---|\n${active.slice(0, 6).map(x => `| ${x.name} | ${STAGES[x.stage]} | ${x.score ?? '—'} | ${x.stage === 'new' ? 'Prendre contact' : x.stage === 'contacted' ? 'Relancer si pas de réponse' : 'Envoyer une proposition'} |`).join('\n')}\n\nDites « Prépare une relance » et je m’occupe du plus avancé. [Voir vos clients](/pipeline)`
    },
    memory: p => `### Ce que je sais de ${p.name}\n- **Offre** : ${p.offer}${p.assumed.price ? '' : ` (${p.price})`}\n- **Clients** : ${p.assumed.segments ? 'à préciser' : lows(p.segments)}\n- **Concurrents** : ${p.assumed.competitors ? 'à préciser' : all(p.competitors)}\n- **Avantages** : ${p.assumed.edge ? 'à préciser' : p.edge}\n\nLe contexte est complet à **${p.completeness} %**.${p.missing.length ? `\n\n**Il manque encore**\n${p.missing.slice(0, 5).map(m => `- ${m}`).join('\n')}\n\n[Compléter « Mon entreprise »](/memory)` : ''}`,
    team: p => `### Votre équipe\n${p.team.map(a => `- **${a.name}** : ${low(a.mission)}`).join('\n')}\n\nVous pouvez ajuster leurs instructions ou en ajouter depuis [Agents](/agents).`,
    approvals: p => p.pendingApprovals.length ? `### Ce qui attend votre accord\n${p.pendingApprovals.slice(0, 6).map((title, i) => `${i + 1}. ${title}`).join('\n')}\n\nCommencez par le premier : mon avis est affiché à côté de chaque élément. [Ouvrir « Valider et publier »](/approvals)` : 'Rien n’attend votre accord en ce moment. Dès qu’un agent prépare une publication ou un email, il apparaît dans [Valider et publier](/approvals).',
    costs: 'En simulation, rien n’est facturé : aucun modèle d’IA n’est appelé. Avec un vrai modèle, chaque exécution et son coût apparaissent dans le [Journal d’activités](/journal?tab=costs), et vous choisissez la stratégie (économie, équilibre, qualité) dans [Réglages](/settings).',
    stage: (name, stage) => `C’est enregistré : **${name}** passe à l’étape « ${STAGES[stage] ?? stage} ». [Voir vos clients](/pipeline)`,
    indicator: (name, value) => `C’est enregistré : **${name}** = ${value}. L’indicateur est à jour sur votre [tableau de bord](/).`,
  },

  deliverables: {
    positioning: p => `**En bref** — ${p.name} doit d’abord mettre en avant ceci : ${low(p.edge)}.\n\n### La promesse\n> Côté ${low(p.segments[0]!)}, le vrai problème est connu : ${pains(p)[0]}. ${p.name} y répond avec une offre simple, « ${p.offer} ».\n\n### Messages par cible\n\n| Cible | Ce qui l’agace | Ce qu’il faut lui dire |\n|---|---|---|\n${p.segments.slice(0, 3).map((s, i) => `| ${s} | ${up(pains(p)[i % 3]!)} | ${[p.edge, `Un interlocuteur unique${near(p)}`, `Un prix annoncé d’avance : ${p.price}`][i % 3]} |`).join('\n')}\n\n### Preuves à réunir\n1. Un témoignage client de deux phrases, avec le nom de l’entreprise.\n2. Une photo ou une démonstration du résultat.\n3. Un chiffre que vous pouvez prouver (délai, volume, satisfaction).\n\n### Décision à prendre\nRetenir une cible principale pour les 30 prochains jours. Ma recommandation : **${p.segments[0]}**.`,
    market: p => `**En bref** — commencer par **${p.segments[0]}** : le besoin est fréquent et la décision rapide.\n\n### Cibles comparées\n\n| Cible | Besoin | Accès | Potentiel | Priorité |\n|---|---|---|---|---|\n${p.segments.slice(0, 4).map((s, i) => `| ${s} | ${['●●●', '●●○', '●●○', '●○○'][i]} | ${['●●●', '●●○', '●○○', '●●○'][i]} | ${['●●○', '●●●', '●●○', '●○○'][i]} | ${i + 1} |`).join('\n')}\n\n### Ce qui déclenche l’achat\n${pains(p).map(x => `- ${up(x)}`).join('\n')}\n\n### Où les trouver${near(p)}\n1. Recommandations de vos clients actuels : le canal le plus efficace au départ.\n2. LinkedIn et les associations professionnelles locales.\n3. Une page dédiée sur votre site, pour les recherches du type « ${low(p.offer)}${p.place ? ` ${p.place}` : ''} ».\n\n### Hypothèse à tester\nContacter 10 prospects de la cible prioritaire et viser 3 réponses en deux semaines.`,
    competitors: p => `**En bref** — vos concurrents se battent sur le prix ou le volume. Votre place est ailleurs : ${low(p.edge)}.\n\n### Comparaison\n\n| Alternative | Force | Faiblesse | Notre réponse |\n|---|---|---|---|\n${p.competitors.slice(0, 5).map((c, i) => `| ${c} | ${['Prix bas et grande capacité', 'Notoriété', 'Proximité', 'Souplesse', 'Offre large'][i % 5]} | ${['Peu de personnalisation', 'Délais de réponse', 'Capacité limitée', 'Qualité inégale', 'Offre difficile à lire'][i % 5]} | ${[p.edge, 'Répondre sous 24 heures', 'S’engager sur la régularité', `Afficher le prix : ${p.price}`, 'Une offre courte et claire'][i % 5]} |`).join('\n')}\n\n### Trois constats\n1. Personne n’affiche clairement ses engagements : les écrire noir sur blanc vous distingue.\n2. Le premier motif de changement est concret : ${pains(p)[0]}.\n3. Un essai court rassure plus qu’une remise.\n\n### À surveiller\nLes changements de prix et les nouveaux services, une fois par mois.`,
    prospects: (p, list) => `**En bref** — ${count(list.length, 'prospect noté', 'prospects notés')} et ajouté${list.length > 1 ? 's' : ''} à votre [pipeline commercial](/pipeline). Le plus prometteur : **${list[0]?.name}** (${list[0]?.score}/100).\n\n| Prospect | Cible | Score | Besoin probable | À contacter |\n|---|---|---|---|---|\n${list.map(d => `| ${d.name} | ${d.segment} | ${d.score} | ${up(d.need)} | ${up(d.contact)} |`).join('\n')}\n\n### Comment le score est calculé\nAdéquation avec votre cible (40), besoin visible (30), facilité d’accès (20), taille (10).\n\n### Suite conseillée\n1. Contacter **${list[0]?.name}** cette semaine.\n2. Garder ${list[1]?.name ? `**${list[1].name}**` : 'les autres'} pour la semaine suivante, après le premier retour.`,
    account: (p, d) => `**En bref** — ${d.name} correspond bien à votre cible « ${d.segment} » (${d.score}/100). Angle conseillé : ${d.need}.\n\n### Fiche\n- **Taille** : ${d.size}\n- **Lieu** : ${d.place || 'à vérifier'}\n- **Interlocuteur** : ${d.contact}\n- **Besoin probable** : ${d.need}\n\n### Ce que ${p.name} peut apporter\n- ${p.offer}\n- ${up(p.edge)}\n\n### Questions à poser\n1. Comment gérez-vous ce sujet aujourd’hui ?\n2. Qu’est-ce qui vous ferait changer de solution ?\n3. Qui décide, et à quelle période ?\n\n### Risque\nUn fournisseur déjà en place. Proposer un essai court plutôt qu’un remplacement complet.`,
    contentStrategy: p => `**En bref** — publier deux fois par semaine, en parlant des problèmes de vos clients avant de parler de vous.\n\n### Trois angles\n1. **Le problème** : ${pains(p)[0]}.\n2. **Les coulisses** : ce qui rend possible votre différence, ${low(p.edge)}.\n3. **Le conseil** : une astuce utile, même pour quelqu’un qui n’achète pas.\n\n### Calendrier sur deux semaines\n\n| Jour | Angle | Format |\n|---|---|---|\n| Mardi | Le problème | Texte court et question |\n| Jeudi | Les coulisses | Photo et récit |\n| Mardi suivant | Le conseil | Liste de trois points |\n| Jeudi suivant | Un client raconte | Citation courte |\n\n### Règles\n- Une idée par publication, une seule question à la fin.\n- Répondre à chaque commentaire dans la journée.\n- Mesurer les interactions trois jours après, puis garder l’angle qui marche.`,
    postNote: (p, post, channel) => `**En bref** — la publication « ${post.title} » est prête pour ${channel}. Elle attend votre accord dans [Valider et publier](/approvals).\n\n### Le choix\n- **Angle** : ${post.angle}\n- **Public** : ${post.audience}\n- **Moment conseillé** : mardi ou jeudi, entre 8 h et 9 h 30\n\n### Après la publication\nRépondre aux premiers commentaires dans l’heure, puis relever les résultats au bout de trois jours.`,
    emailNote: (p, targets) => `**En bref** — ${targets.length > 1 ? `les emails pour ${all(targets.map(x => `**${x}**`))} sont prêts. Ils attendent` : `l’email pour **${targets[0]}** est prêt. Il attend`} votre accord dans [Valider et publier](/approvals).\n\n### Le choix\n- **Angle** : ${pains(p)[0]}\n- **Demande** : un échange de dix minutes, facile à accepter\n- **Relance** : une seule, cinq jours plus tard, avec un élément nouveau`,
    webPresence: p => `**En bref** — un client doit comprendre en cinq secondes ce que vous faites, pour qui, et comment vous joindre.\n\n### À corriger en premier\n\n| Point | Pourquoi | Effort |\n|---|---|---|\n| Titre de la page d’accueil : « ${p.offer}${near(p)} » | Il doit dire ce que vous vendez | Faible |\n| Tarif de départ visible (${p.price}) | Il évite les demandes hors budget | Faible |\n| Fiche d’établissement à jour | Première chose que l’on voit en vous cherchant | Faible |\n| Deux témoignages de clients | Ils rassurent avant le premier contact | Moyen |\n\n### Ensuite\nUne page par cible : ${lows(p.segments.slice(0, 3))}.`,
    seo: p => `**En bref** — viser des recherches précises et locales, où la concurrence est faible et l’intention d’achat forte.\n\n| Recherche | Intention | Page à créer |\n|---|---|---|\n| ${low(p.offer)}${p.place ? ` ${low(p.place)}` : ''} | Achat | Page d’offre |\n| ${low(p.segments[0]!)} : quel fournisseur choisir | Comparaison | Guide |\n| prix ${low(p.offer)} | Achat | Page de tarifs |\n| ${low(p.competitors[0]!)} alternative | Comparaison | Page de comparaison |\n\n### Vérifications techniques\n1. Un titre et une description propres à chaque page.\n2. Un temps d’affichage sous deux secondes sur mobile.\n3. Des liens entre l’offre, les tarifs et le contact.\n\n### Mesure\nRelever les clics et la position quatre semaines après la mise en ligne.`,
    roadmap: p => `**En bref** — ${p.goals.length ? `tout part de l’objectif « ${p.goals.find(g => g.status !== 'achieved')?.name ?? p.goals[0]!.name} »` : 'fixer d’abord un objectif chiffré, puis garder trois chantiers au maximum'}.\n\n### Maintenant (ce mois-ci)\n${(p.openTasks.filter(x => x.horizon === 'now').slice(0, 3).map(x => `- ${x.title}`).join('\n')) || `- Choisir la cible prioritaire : ${p.segments[0]}\n- Contacter cinq prospects`}\n\n### Ensuite\n${(p.openTasks.filter(x => x.horizon === 'next').slice(0, 3).map(x => `- ${x.title}`).join('\n')) || '- Publier deux fois par semaine\n- Recueillir deux témoignages'}\n\n### Plus tard\n${(p.openTasks.filter(x => x.horizon === 'later').slice(0, 2).map(x => `- ${x.title}`).join('\n')) || '- Automatiser le suivi des résultats'}\n\n### Règle de décision\nUne tâche qui ne fait avancer aucun objectif passe à « Plus tard ».`,
    report: p => `**En bref** — ${byStage(p, 'customer').length ? `${count(byStage(p, 'customer').length, 'client signé', 'clients signés')}` : 'aucun client signé pour l’instant'}, ${count(byStage(p, 'discussion').length, 'prospect en discussion', 'prospects en discussion')}.\n\n### Activité\n\n| Élément | Total |\n|---|---|\n| Prospects suivis | ${p.prospects.length} |\n| Emails mesurés | ${p.results.emails} |\n| Réponses | ${p.results.replies} |\n| Publications mesurées | ${p.results.posts} |\n| Interactions | ${p.results.interactions} |\n\n### Objectifs\n${p.goals.map(goalLine).join('\n') || '- Aucun objectif enregistré'}\n\n### La semaine prochaine\n${priorities(p).slice(0, 3).map((x, i) => `${i + 1}. ${x}`).join('\n') || '1. Fixer un objectif chiffré.'}`,
    budget: p => `**En bref** — garder les dépenses fixes basses tant que les ventes de « ${p.offer} » ne sont pas régulières.\n\n| Poste | Part conseillée | Remarque |\n|---|---|---|\n| Production et livraison | 45 % | À suivre chaque semaine |\n| Vente et communication | 20 % | Priorité au contact direct |\n| Outils | 10 % | Un outil par besoin, pas plus |\n| Réserve | 25 % | Trois mois de charges à terme |\n\n### Seuil à surveiller\nCombien de ventes à ${p.price} couvrent vos charges du mois ? Notez ce chiffre sur la page Accueil.`,
    pricing: p => `**En bref** — garder un prix d’appel lisible (${p.price}) et créer une formule au-dessus pour les clients exigeants.\n\n| Formule | Pour qui | Contenu |\n|---|---|---|\n| Découverte | Nouveaux clients | Essai court, sans engagement |\n| ${p.offer} | ${p.segments[0]} | L’essentiel, ${p.price} |\n| Sur mesure | ${p.segments[1] ?? p.segments[0]} | Volume, suivi dédié, priorité |\n\n### Test proposé\nPrésenter les trois formules aux cinq prochains prospects et noter laquelle ils choisissent.`,
    tech: p => `**En bref** — aucun changement urgent. Sécuriser d’abord ce qui bloque ${p.name} en cas de panne.\n\n### Points à vérifier\n1. Sauvegarde testée au moins une fois par trimestre.\n2. Accès nominatifs et double authentification.\n3. Un outil par usage : supprimer les doublons.\n\n### Prochaine amélioration utile\nRelier vos demandes entrantes à votre liste de clients pour ne perdre aucun contact.`,
    generic: (p, title, task) => `**En bref** — voici un premier travail sur « ${title} », fondé sur ce que je sais de ${p.name}.\n\n### Constat\n- Cible principale : ${p.segments[0]}\n- Son problème : ${pains(p)[0]}\n- Votre atout : ${p.edge}\n\n### Recommandations\n1. Traiter d’abord la demande la plus concrète : ${low(task.replace(/^#.*\n+/, '').split('\n')[0]!.slice(0, 160))}\n2. Tester auprès de trois clients avant de généraliser.\n3. Fixer une date et un critère simple pour décider de la suite.`,
  },
  posts: [
    p => ({
      angle: 'le problème du client', title: 'Ce que nos clients nous disent en premier', audience: p.segments[0]!,
      content: `${up(pains(p)[0])}.\n\nC’est la première chose dont on nous parle, côté ${low(p.segments[0]!)}.\n\nPas du prix. Pas de la concurrence. De ça.\n\nChez ${p.name}, nous avons fait un choix simple : ${low(p.edge)}.\n\nCe que cela change au quotidien :\n→ on sait à quoi s’attendre\n→ on a un seul interlocuteur\n→ on connaît le prix avant de commencer\n\nEt chez vous, qu’est-ce qui coince le plus ?`,
    }),
    p => ({
      angle: 'les coulisses', title: 'Ce que vous ne voyez pas', audience: p.segments[0]!,
      content: `On nous demande souvent comment nous faisons.\n\nLa réponse tient en une phrase : ${low(p.edge)}.\n\nDerrière, il y a une organisation précise :\n1. Nous écoutons avant de proposer.\n2. Nous commençons petit, pour vérifier que cela convient.\n3. Nous ajustons, puis nous tenons le rythme.\n\nRien de spectaculaire. Mais c’est ce qui fait que nos clients restent.`,
    }),
    p => ({
      angle: 'le conseil utile', title: 'Trois questions à poser avant de choisir', audience: p.segments[1] ?? p.segments[0]!,
      content: `Vous comparez plusieurs solutions ? Posez ces trois questions avant de décider :\n\n1. Que se passe-t-il le jour où quelque chose ne va pas ?\n2. Qui me répond, et en combien de temps ?\n3. Le prix annoncé est-il le prix payé ?\n\nLes réponses en disent plus long qu’une brochure.\n\nChez ${p.name}, nous y répondons par écrit, avant le premier jour.\n\nQuelle question ajouteriez-vous à la liste ?`,
    }),
    p => ({
      angle: 'l’offre expliquée simplement', title: `${p.offer} : ce que ça change`, audience: p.segments[0]!,
      content: `« ${p.offer} » : qu’est-ce que cela veut dire, concrètement ?\n\n✔ Pour qui : ${lows(p.segments.slice(0, 2))}${near(p)}\n✔ Ce que vous y gagnez : ${low(p.edge)}\n✔ Combien : ${p.price}\n\nEt si cela ne vous convient pas, nous vous le dirons dès le premier échange.`,
    }),
  ],
  article: p => ({ title: `${p.offer} : comment bien choisir${near(p)}`, keyword: `${low(p.offer)}${p.place ? ` ${low(p.place)}` : ''}`, content: `# ${p.offer} : comment bien choisir${near(p)}\n\nVous connaissez sans doute le problème : ${pains(p)[0]}. Voici comment comparer les solutions sans y passer la semaine.\n\n## Les trois critères qui comptent\n\n1. **La régularité.** Demandez des exemples, pas des promesses.\n2. **Le délai de réponse.** Un bon prestataire répond le jour même.\n3. **Le prix complet.** Vérifiez ce qui est compris.\n\n## Ce que propose ${p.name}\n\n${up(p.edge)}. Notre formule « ${p.offer} » est proposée à ${p.price}.\n\n## Questions fréquentes\n\n**Peut-on essayer avant de s’engager ?** Oui, nous commençons toujours petit.\n\n**À qui s’adresse l’offre ?** ${all(p.segments.slice(0, 3))}.` }),
  email: (p, d) => ({
    title: `Prise de contact : ${d.name}`,
    summary: `Premier contact avec ${d.name} (${d.score}/100). L’objectif est d’obtenir un court échange, pas de vendre par email.`,
    content: `Objet : ${d.name} et ${p.name}\n\nBonjour,\n\nJe vous écris car plusieurs de nos clients avaient le même souci avant de travailler avec nous : ${d.need}.\n\n${p.name} propose une réponse simple :\n- ${low(p.offer)} ;\n- ${low(p.edge)} ;\n- un tarif annoncé d’avance, à partir de ${p.price}.\n\nEst-ce un sujet pour vous en ce moment ?${d.score >= 85 ? ' Je suis disponible mardi à 10 h ou jeudi à 14 h : dix minutes suffisent.' : ''}\n\nBien cordialement,\nL’équipe ${p.name}`,
  }),
  followUp: (p, d) => ({
    title: `Relance : ${d.name}`,
    summary: `Relance courte pour ${d.name}, avec une proposition facile à accepter.`,
    content: `Objet : Re : ${d.name} et ${p.name}\n\nBonjour,\n\nJe me permets de revenir vers vous. Pour vous faire une idée sans engagement, nous proposons un essai d’une semaine de « ${p.offer} ».\n\nSi ce n’est pas le bon moment, dites-le-moi simplement : je reviendrai vers vous plus tard.\n\nBien cordialement,\nL’équipe ${p.name}`,
  }),
  prospectSummary: d => `Entreprise fictive (simulation). Cible « ${d.segment} », ${d.size}${d.place ? `, ${d.place}` : ''}. Besoin probable : ${d.need}.`,
  competitorSummary: (p, name) => `Alternative que vos clients comparent à ${p.name}. À compléter : offre et prix de « ${name} ».`,

  consolidate: {
    review: 'Travail complet, appuyé sur la mémoire du business.',
    title: 'Mission terminée',
    none: 'livrable prêt.',
    waiting: 'Ce qui vous attend',
    next: 'La suite, dans l’ordre',
    approvals: n => `**${count(n, 'élément attend', 'éléments attendent')} votre accord** : relisez, ajustez, puis validez. [Ouvrir « Valider et publier »](/approvals)`,
    prospects: names => `**${count(names.length, 'nouveau prospect', 'nouveaux prospects')}** dans votre [pipeline commercial](/pipeline) : ${all(names.slice(0, 4))}.`,
    steps: {
      publish: 'Validez ce qui est prêt dans [Valider et publier](/approvals).',
      contact: 'Dites-moi « Prépare une prise de contact » pour écrire au meilleur prospect.',
      time: 'Faites avancer le temps depuis le [tableau de bord](/) pour voir comment le marché réagit.',
      memory: 'Complétez [Mon entreprise](/memory) : les prochains livrables seront plus précis.',
      roadmap: 'Choisissez la prochaine tâche dans le [plan d’action](/tasks).',
    },
  },
  activation: p => ({
    goals: [
      { name: 'Clarifier le positionnement', metric: 'Proposition de valeur validée', target: '1', deadline: '30 jours' },
      { name: 'Obtenir les premiers prospects qualifiés', metric: 'Prospects qualifiés', target: '20', deadline: '60 jours' },
      { name: 'Signer de nouveaux clients', metric: 'Clients signés', target: '3', deadline: '90 jours' },
      { name: 'Installer une présence régulière', metric: 'Publications par semaine', target: '2', deadline: '90 jours' },
    ],
    roadmap: [
      ...(p.missing.length ? [{ title: 'Compléter le contexte du business', description: `Préciser : ${p.missing.slice(0, 3).join(', ').toLowerCase()}.`, horizon: 'now' as const, agents: [], priority: 1 }] : []),
      { title: 'Formaliser le positionnement', description: `Dire en une phrase pourquoi choisir ${p.name}.`, horizon: 'now', agents: ['product-strategist'], skill: 'positioning', priority: 1 },
      { title: 'Comparer les concurrents', description: `Offres, prix, forces et faiblesses : ${all(p.competitors.slice(0, 3))}.`, horizon: 'now', agents: ['market-analyst'], skill: 'competitor-analysis', priority: 2 },
      { title: 'Trouver les premiers prospects', description: `Une liste courte et notée : ${low(p.segments[0]!)}${near(p)}.`, horizon: 'now', agents: ['lead-researcher', 'account-analyst'], skill: 'prospect-research', priority: 2 },
      { title: 'Définir la ligne éditoriale', description: 'Trois angles et un rythme de publication tenable.', horizon: 'next', agents: ['content-strategist'], skill: 'content-strategy', priority: 2 },
      { title: 'Vérifier la présence en ligne', description: 'Site, fiche d’établissement et réseaux : ce que voit un client qui vous cherche.', horizon: 'next', agents: ['content-strategist', 'seo-specialist'], skill: 'web-presence-audit', priority: 3 },
      { title: 'Mettre en place le suivi des résultats', description: 'Un rapport court chaque semaine, à partir de vos indicateurs.', horizon: 'later', agents: ['planner'], skill: 'weekly-report', priority: 3 },
    ],
    done: 'Voici des objectifs et un plan de travail de départ. Ajustez-les avant de les activer.',
  }),
  review: p => [
    p.prospects.length && !p.results.emails
      ? { kind: 'opportunity', title: 'Vos prospects attendent un premier contact', detail: `${count(p.prospects.length, 'prospect est', 'prospects sont')} dans « Pipeline commercial » et aucun email n’a encore été mesuré. Commencez par ${p.prospects[0]!.name}.`, why: 'Un prospect qualifié perd de sa valeur s’il n’est pas contacté dans le mois.' }
      : { kind: 'opportunity', title: `Une page dédiée à la cible « ${p.segments[1] ?? p.segments[0]} »`, detail: 'Cette cible n’a encore ni contenu ni offre qui lui parle directement.', why: 'Vos contenus s’adressent surtout à la première cible.' },
    p.assumed.edge
      ? { kind: 'risk', title: 'Votre différence n’est écrite nulle part', detail: 'Sans avantage clair, les messages ressemblent à ceux des concurrents. Répondez à la question sur vos avantages dans la mémoire.', why: 'La mémoire ne contient pas de réponse sur vos avantages.' }
      : { kind: 'improvement', title: 'Mettre votre avantage en première ligne', detail: `« ${up(p.edge)} » devrait apparaître en tête de la page d’accueil et de chaque email.`, why: 'C’est l’argument que vos concurrents ne peuvent pas reprendre.' },
  ],
  reviewDone: 'Revue terminée : mes constats sont enregistrés dans les conseils.',
  advice: {
    ready: {
      post: { summary: 'Prêt à publier : le message part du client, reste concret et finit par une question.', points: [{ kind: 'ok', text: 'Le ton est sobre et le texte se lit en moins d’une minute.' }, { kind: 'ok', text: 'La question finale invite à commenter.' }, { kind: 'tip', text: 'Répondez aux premiers commentaires dans l’heure.' }] },
      email: { summary: 'Prêt à envoyer : l’email parle du destinataire et propose deux créneaux faciles à accepter.', points: [{ kind: 'ok', text: 'Un seul sujet, une seule demande.' }, { kind: 'ok', text: 'Deux créneaux précis.' }, { kind: 'warn', text: 'Vérifiez le nom du destinataire et votre agenda avant l’envoi.' }] },
    },
    post: (p, content) => ({
      summary: 'Le message est clair et parle du client avant de parler de vous. Il manque une question finale : c’est elle qui déclenche les commentaires.',
      points: [{ kind: 'ok', text: 'Le ton est sobre et le texte se lit en moins d’une minute.' }, { kind: 'warn', text: 'Vérifiez que chaque engagement cité est bien tenu aujourd’hui.' }, { kind: 'tip', text: 'Ajoutez une seule question, précise, à la fin.' }],
      suggestion: `${content.trim()}\n\nEt vous, qu’est-ce qui vous ferait gagner le plus de temps en ce moment${p.b2b ? ' dans votre établissement' : ''} ?`,
    }),
    email: (_p, content) => ({
      summary: 'L’email est court et centré sur le destinataire. Une proposition de date le rendrait plus facile à accepter.',
      points: [{ kind: 'ok', text: 'Un seul sujet, une seule demande.' }, { kind: 'warn', text: 'Vérifiez le nom du destinataire avant l’envoi.' }, { kind: 'tip', text: 'Proposez deux créneaux précis plutôt qu’une question ouverte.' }],
      suggestion: content.replace(/\n\n(Bien cordialement)/, '\n\nJe suis disponible mardi à 10 h ou jeudi à 14 h : dix minutes suffisent.\n\n$1'),
    }),
    deal: {
      summary: 'Cette commande correspond à votre offre et à votre cible. Confirmer fait passer le prospect à l’étape « Client » et met vos objectifs à jour.',
      points: [{ kind: 'ok', text: 'Le prospect a répondu favorablement et un échange a eu lieu.' }, { kind: 'tip', text: 'Demandez-lui un court témoignage dans un mois.' }],
    },
    other: {
      summary: 'La proposition est cohérente avec ce que je sais de votre business. À vous de décider.',
      points: [{ kind: 'ok', text: 'Aucune contradiction avec la mémoire.' }, { kind: 'warn', text: 'Relisez les noms et les chiffres avant de valider.' }],
    },
    question: 'La mémoire ne contient pas la réponse. Voici un exemple courant dans votre secteur, à corriger avec vos propres mots.',
    questionTip: 'Même une réponse courte aide les agents. Vous pourrez la compléter plus tard.',
    done: 'Avis enregistré.',
  },
}
