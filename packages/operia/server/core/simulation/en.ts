import type { Pack, Profile } from './types'

// Simulation : textes en anglais. Voir types.ts pour le rôle de chaque entrée.

const low = (value: string) => (/^\p{Lu}{2}/u.test(value) ? value : value.charAt(0).toLowerCase() + value.slice(1))
const up = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const all = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '')
const lows = (items: string[]) => all(items.map(low))
const near = (p: Profile) => (p.place ? ` in ${p.place}` : '')
const pains = (p: Profile) => en.sectors[p.sector].pains
const STAGES: Record<string, string> = { new: 'new', contacted: 'contacted', discussion: 'in discussion', customer: 'customer', lost: 'lost' }
const STATUS: Record<string, string> = { achieved: 'achieved', on_track: 'on track', behind: 'behind', late: 'past its due date', no_target: 'no target', unmeasured: 'not measured' }
const goalLine = (g: Profile['goals'][number]) => `- **${g.name}**: ${g.target ? `${g.current ?? 0} of ${g.target}, ` : ''}${STATUS[g.status] ?? g.status}`
const byStage = (p: Profile, stage: string) => p.prospects.filter(x => x.stage === stage)
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function priorities(p: Profile): string[] {
  const hot = byStage(p, 'new').filter(x => (x.score ?? 0) >= 70)
  const open = byStage(p, 'discussion')
  const late = p.goals.find(g => ['behind', 'late'].includes(g.status))
  const task = p.openTasks[0]
  return [
    p.pendingApprovals.length ? `**Decide on what is waiting for you**: ${count(p.pendingApprovals.length, 'item', 'items')}, starting with "${p.pendingApprovals[0]}". [Open “Approve and publish”](/approvals)` : '',
    open.length ? `**Close with ${open[0]!.name}**, already in discussion. [See your customers](/pipeline)` : '',
    hot.length ? `**Contact ${hot[0]!.name}** (score ${hot[0]!.score}): your most promising prospect. Tell me "Prepare a first contact".` : '',
    late ? `**Catch up on the goal "${late.name}"**, which is behind schedule.` : '',
    task ? `**Move forward on "${task.title}"**${task.agent ? ', which an agent can do for you' : ''}. [Open the action plan](/tasks)` : '',
    p.openQuestions.length ? `**Answer a question**: "${p.openQuestions[0]}" [Answer](/memory)` : '',
    !p.prospects.length ? '**Fill your pipeline**: ask me "Find me new customers".' : '',
    !p.results.posts ? '**Start speaking up**: ask me "Prepare LinkedIn posts".' : '',
  ].filter(Boolean)
}

export const en: Pack = {
  sectors: {
    food: {
      segments: ['Independent restaurants', 'Hotels and guest houses', 'Offices and coworking spaces'],
      pains: ['irregular deliveries that disrupt service', 'quality that changes from one day to the next', 'orders placed by phone early in the morning'],
      rivals: ['Food wholesalers', 'Industrial producers', 'Local artisans'],
      offer: 'Daily delivery subscription', price: '$320 per month', edge: 'products made the same day and delivered before service', tools: 'Till, order spreadsheet, WhatsApp, Instagram',
    },
    hospitality: {
      segments: ['Business travellers', 'Couples on a weekend break', 'Companies hosting offsites'],
      pains: ['bookings that go through costly platforms', 'offers that are hard to compare before booking', 'an impersonal welcome'],
      rivals: ['National chains', 'Booking platforms', 'Neighbouring venues'],
      offer: 'Direct booking stay package', price: '$145 per night', edge: 'a personal welcome and the best rate when booking direct', tools: 'Booking software, Google Business, Instagram',
    },
    retail: {
      segments: ['Regular neighbourhood customers', 'Online shoppers aged 25 to 45', 'Companies buying gifts'],
      pains: ['too much choice and little advice', 'unclear delivery times', 'products with no clear origin'],
      rivals: ['Large marketplaces', 'National retailers', 'Specialist shops'],
      offer: 'Monthly selection delivered home', price: '$39 per month', edge: 'a short, well-explained selection delivered within 48 hours', tools: 'Online store, email tool, Instagram',
    },
    wellness: {
      segments: ['Working adults aged 30 to 55', 'Regular athletes', 'Companies investing in well-being at work'],
      pains: ['appointments that are hard to find', 'follow-up that ends with the session', 'prices discovered at the last minute'],
      rivals: ['Franchises', 'Independent practitioners', 'Mobile apps'],
      offer: 'Personal follow-up plan', price: '$89 per month', edge: 'personal follow-up between sessions and evening slots', tools: 'Online calendar, Google Business, Instagram',
    },
    trades: {
      segments: ['Homeowners who renovate', 'Building managers', 'Shops and offices'],
      pains: ['quotes that take weeks to arrive', 'projects that overrun', 'nobody to answer once the work is done'],
      rivals: ['National networks', 'Independent tradespeople', 'Matching platforms'],
      offer: 'Annual maintenance plan', price: '$490 per year', edge: 'a quote within 48 hours and one contact from start to finish', tools: 'Quoting software, shared calendar, Google Business',
    },
    software: {
      segments: ['High-traffic publishers', 'Online retailers with 10 to 200 employees', 'Web agencies'],
      pains: ['a bill that climbs with traffic', 'tools the team no longer controls', 'slow pages that drive visitors away'],
      rivals: ['International cloud suites', 'Open source tools', 'In-house builds'],
      offer: 'Team plan', price: '$49 per month', edge: 'a predictable price and a one-day setup', tools: 'GitHub, Slack, support tool, LinkedIn',
    },
    agency: {
      segments: ['Growing small businesses', 'Shops going online', 'Associations and local authorities'],
      pains: ['projects that drag on without measurable results', 'an image that no longer reflects the company', 'too many suppliers to coordinate'],
      rivals: ['Large agencies', 'Freelancers', 'In-house teams'],
      offer: 'Six-week redesign', price: '$4,800', edge: 'a small senior team and a schedule that holds', tools: 'Figma, Notion, LinkedIn, tracking spreadsheet',
    },
    consulting: {
      segments: ['Companies with 20 to 200 employees', 'Owners taking over a business', 'Teams being reorganised'],
      pains: ['decisions that stall for lack of figures', 'teams pulling in different directions', 'reports that stay in a drawer'],
      rivals: ['Large consultancies', 'Independent consultants', 'Management software'],
      offer: 'Five-day diagnosis', price: '$4,500', edge: 'an action plan you can apply from the first week', tools: 'Spreadsheet, video calls, LinkedIn, online invoicing',
    },
    generic: {
      segments: ['Small local companies', 'Self-employed professionals', 'People referred by customers'],
      pains: ['no time to compare offers', 'suppliers who are hard to reach', 'prices that are hard to read'],
      rivals: ['National players', 'Independents', 'Home-made solutions'],
      offer: 'Starter offer', price: '$290', edge: 'an answer within 24 hours and a price announced up front', tools: 'Spreadsheet, email, LinkedIn',
    },
  },
  orgs: [
    { match: /restaurant|bistro|diner|cater/i, forms: ['{n} Restaurant', '{n} Bistro', '{n} Kitchen'] },
    { match: /hotel|guest|travel|stay/i, forms: ['Hotel {n}', '{n} House', '{n} Residence'] },
    { match: /agenc|studio|freelance/i, forms: ['{n} Agency', 'Studio {n}', '{n} Works'] },
    { match: /publish|media|saas|start|software|developer|site/i, forms: ['{n} Media', '{n} Labs', '{n} Digital'] },
    { match: /shop|retail|store/i, forms: ['{n} Store', '{n} Goods', '{n} & Co'] },
    { match: /school|training|universit/i, forms: ['{n} School', '{n} Institute', '{n} Campus'] },
    { match: /clinic|health|medical|practi/i, forms: ['{n} Clinic', '{n} Practice', '{n} Centre'] },
    { match: /authorit|association|building manager/i, forms: ['{n} Association', '{n} Property Management', '{n} Collective'] },
    { match: /industr|factor|manufactur/i, forms: ['{n} Industries', '{n} Manufacturing', '{n} Workshops'] },
  ],
  defaultOrgs: ['{n} & Partners', '{n} Group', '{n} Services', '{n} Partners'],
  names: ['Bellhaven', 'Northmere', 'Arcadel', 'Riverdon', 'Fairwick', 'Mirabrook', 'Castleby', 'Lumenford', 'Tavermoor', 'Solace Hill', 'Brayfield', 'Quintrell', 'Marlowe Bay', 'Clearwen', 'Orielton', 'Halvane'],
  sizes: ['8 people', '15 people', '25 people', '40 people', '80 people'],
  contacts: ['the owner', 'the purchasing manager', 'the general manager', 'the head of operations'],
  footer: '*Simulation: the companies, figures and reactions mentioned here are fictitious. Connect an AI model in [Settings](/settings) for real work.*',
  assumedNote: items => `> **To confirm**: the memory lacks information, so this work uses examples from your industry for ${all(items)}. [Complete “My business”](/memory)`,
  assumedLabels: { segments: 'target customers', competitors: 'competitors', edge: 'your advantages', price: 'pricing' },
  checks: ['Tone follows your communication rules', 'No results claimed without proof', 'A single call to action'],

  extract: (p, facts) => ({
    summary: `${p.name}: ${p.activity ? low(p.activity.replace(/[.\s]+$/, '')) : 'activity to be specified'}.${facts.segments.length ? ` Target customers from your description: ${lows(facts.segments)}.` : ''}${p.place ? ` Area: ${p.place}.` : ''}`,
    identity: `## What ${p.name} does\n${p.activity || 'Activity to be specified.'}\n\n## First reading\n- **Trade**: ${p.activity ? low(p.activity.split(/[.,;]/)[0]!) : 'to be specified'}\n- **Customers**: ${facts.segments.length ? lows(facts.segments) : 'to be specified'}\n- **Sales**: ${p.b2b ? 'mainly to businesses' : 'mainly to consumers'}${p.place ? `\n- **Area**: ${p.place}` : ''}`,
    offer: facts.prices.length ? `## Prices found in your sources\n${facts.prices.map(price => `- ${price}`).join('\n')}` : '',
    customers: facts.segments.length ? `## Customers mentioned in your description\n${facts.segments.map(s => `- ${s}`).join('\n')}` : '',
    segmentSummary: name => `Target mentioned in the description of the activity: ${low(name)}${near(p)}.`,
    priceName: 'Price found',
    done: 'Your sources are analysed: summary, first records and targeted questions are saved.',
  }),
  questions: (p) => {
    const s = en.sectors[p.sector]
    return {
      customers: { question: 'Who are your target customers (type, size, industry, problem to solve)?', why: 'I could not find who you sell to, and this drives both content and prospecting.', answer: `${all(s.segments)}${near(p)}. Their main problem: ${s.pains[0]}.` },
      competitors: { question: 'Who are your main competitors or alternatives?', why: 'Knowing the alternatives helps explain why people should choose you.', answer: `${all(s.rivals)}.` },
      pricing: { question: 'What is your pricing model?', why: 'Prices do not appear in the analysed sources.', answer: `${s.offer}: ${s.price}.` },
      edge: { question: 'What are your advantages over competing solutions?', why: 'Your advantages feed every message: content, emails, home page.', answer: `${up(s.edge)}.` },
      goals: { question: 'What result do you want to reach in the next three months?', why: 'A numeric goal makes it possible to order the work plan.', answer: p.b2b ? 'Sign 3 new customers in 90 days.' : 'Win 50 new customers in 90 days.' },
    }
  },
  answerFor: (p, topic) => {
    const s = en.sectors[p.sector]
    if (topic === 'resources') return `${s.tools}.`
    if (topic === 'processes') return 'A request comes in, we answer within 24 hours with a quote, then one contact follows the customer until delivery.'
    if (topic === 'offer') return `${s.offer}: ${s.price}.`
    if (topic === 'customers') return `${all(s.segments)}${near(p)}.`
    if (topic === 'market') return `${all(s.rivals)}.`
    if (topic === 'goals') return p.b2b ? 'Sign 3 new customers in 90 days.' : 'Win 50 new customers in 90 days.'
    return `${p.name} stands out through ${s.edge}.`
  },

  plans: {
    acquisition: (p, request) => ({
      title: 'Find new customers',
      rationale: `Start from what sets you apart, choose the most accessible target${near(p)}, then contact a few well-chosen prospects rather than a long list.`,
      steps: [
        { agent: ['product-strategist'], skill: 'positioning', title: 'Clarify the promise', task: `Summarise what ${p.name} brings to its customers and what sets it apart. Original request: ${request}`, why: 'It knows your offer and your positioning.', expected: 'A promise, three key messages and the proof to gather.', deliverable: 'Promise and key messages' },
        { agent: ['market-analyst'], skill: 'market-analysis', title: 'Choose the priority target', task: `Compare the possible targets (${lows(p.segments.slice(0, 3))}) and recommend where to start.`, why: 'It compares targets by potential and access.', expected: 'A table of ranked targets and a recommendation.', deliverable: 'Targets ranked by priority' },
        { agent: ['lead-researcher', 'account-analyst'], skill: 'prospect-research', title: 'Find and score prospects', task: `Identify prospects matching the priority target${near(p)} and score how well they fit.`, why: 'It researches and qualifies prospects.', expected: 'A short list of scored prospects, saved in the pipeline.', deliverable: 'Scored prospects in your pipeline' },
        { agent: ['prospecting-agent'], skill: 'outreach-email', title: 'Prepare the first contact', task: 'Write a personalised email for each of the three best prospects and submit them for approval.', why: 'It writes short, personalised messages.', expected: 'Emails ready for review.', deliverable: 'First contact emails to approve' },
        { agent: ['social-media-manager'], skill: 'linkedin-post', title: 'Get noticed by this target', task: 'Write a post about the problem of the target and submit it for approval.', why: 'It adapts your messages to each network.', expected: 'A post ready for review.', deliverable: 'A post to approve' },
      ],
      missingAgent: 'lead-researcher',
    }),
    content: (p, request) => ({
      title: 'Prepare your next posts',
      rationale: 'First choose angles that help your customers, then write. Nothing is published without your approval.',
      steps: [
        { agent: ['content-strategist'], skill: 'content-strategy', title: 'Choose the angles', task: `Suggest three content angles and a two-week calendar. Original request: ${request}`, why: 'It builds your editorial line.', expected: 'Three angles and a calendar.', deliverable: 'Angles and a two-week calendar' },
        { agent: ['social-media-manager', 'content-strategist'], skill: 'linkedin-post', title: 'Write the post', task: `Write the first post for ${low(p.segments[0]!)} and submit it for approval.`, why: 'It writes with the codes of each network in mind.', expected: 'A post ready for review.', deliverable: 'A post to approve' },
      ],
    }),
    competitors: p => ({
      title: 'Compare your competitors',
      rationale: 'See what your customers really compare, then turn it into a clear argument.',
      steps: [
        { agent: ['market-analyst'], skill: 'competitor-analysis', title: 'Map the competitors', task: `Compare ${all(p.competitors.slice(0, 4))}: offer, price, strengths, weaknesses.`, why: 'It follows the market and the alternatives.', expected: 'A comparison table and three findings.', deliverable: 'Comparison table' },
        { agent: ['product-strategist'], skill: 'positioning', title: 'Turn it into an argument', task: 'State what sets the offer apart, based on the comparison.', why: 'It looks after your positioning.', expected: 'A promise and three key messages.', deliverable: 'Differentiation arguments' },
      ],
    }),
    roadmap: () => ({
      title: 'Build your work plan',
      rationale: 'Start from your goals, keep few workstreams, give each one a due date.',
      steps: [
        { agent: ['planner'], skill: 'roadmap-planning', title: 'Order the priorities', task: 'Break the goals down into short tasks, each with an owner and a due date.', why: 'It turns goals into a work plan.', expected: 'A plan over three horizons.', deliverable: 'Prioritised work plan' },
      ],
    }),
    followup: p => ({
      title: 'Follow up with your prospects',
      rationale: 'A short, useful follow-up sent to the most advanced prospect.',
      steps: [
        { agent: ['account-analyst', 'lead-researcher'], skill: 'account-research', title: 'Review the prospect', task: `Summarise where ${p.prospects.find(x => !['customer', 'lost'].includes(x.stage))?.name ?? 'your best prospect'} stands and the best angle for what comes next.`, why: 'It prepares a brief before each exchange.', expected: 'A brief and an angle.', deliverable: 'Prospect brief' },
        { agent: ['prospecting-agent', 'social-media-manager'], skill: 'outreach-email', title: 'Write the follow-up', task: 'Write a short follow-up and submit it for approval.', why: 'It writes short, personalised messages.', expected: 'An email ready for review.', deliverable: 'A follow-up to approve' },
      ],
      missingAgent: 'prospecting-agent',
    }),
    presence: () => ({
      title: 'Improve your online presence',
      rationale: 'Check what a customer sees when looking for you, then fix the most visible points first.',
      steps: [
        { agent: ['content-strategist'], skill: 'web-presence-audit', title: 'Check your storefront', task: 'Review the website, the business listing and the social accounts.', why: 'It knows your messages and channels.', expected: 'Fixes ranked by effort.', deliverable: 'Fixes to make first' },
        { agent: ['seo-specialist'], skill: 'seo-audit', title: 'Target useful searches', task: 'List what your customers search for and the page to create for each search.', why: 'It improves your visibility in search engines.', expected: 'Five searches and the matching pages.', deliverable: 'Searches to target' },
      ],
    }),
  },
  planReady: (plan, note) => `I prepared a plan in ${count(plan.steps, 'step', 'steps')}: **${plan.title}**. You can adjust it, remove a step or ask for a pause before one of them. Nothing starts before you agree.${note ? `\n\n${note}` : ''}`,
  missingAgent: role => `Note: your team has no "${role}" agent. I adapted the plan; you can add this agent from [Agents](/agents).`,
  chat: {
    intro: p => `I am the orchestrator of **${p.name}**. Tell me what you want to achieve: I propose a plan and the agents take care of it once you agree.\n\nFor example:\n- "Find me new customers"\n- "Prepare LinkedIn posts"\n- "Compare my competitors"\n- "What should I focus on this week?"`,
    noted: 'Noted: I added it to the memory of your business and every agent will take it into account.',
    noteHeading: 'User note',
    noteReason: 'Information given in the conversation',
    status: (p) => {
      const r = p.results
      return [
        `### Where ${p.name} stands`,
        p.prospects.length
          ? `**Pipeline**: ${(['new', 'contacted', 'discussion', 'customer'] as const).map(s => `${STAGES[s]}: ${byStage(p, s).length}`).join(' · ')}.`
          : '**Pipeline**: still empty. Ask me "Find me new customers" to get started.',
        r.posts || r.emails
          ? `**Measured results**: ${[r.posts ? `${count(r.posts, 'post', 'posts')}, ${r.interactions} interactions` : '', r.emails ? `${count(r.emails, 'email', 'emails')}, ${count(r.replies, 'reply', 'replies')}, ${count(r.meetings, 'meeting', 'meetings')}` : ''].filter(Boolean).join('; ')}.`
          : '**Results**: nothing measured yet.',
        p.goals.length ? `**Goals**\n${p.goals.map(goalLine).join('\n')}` : '',
        priorities(p).length ? `### What I would do now\n${priorities(p).slice(0, 2).map((x, i) => `${i + 1}. ${x}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n')
    },
    next: (p) => {
      const list = priorities(p).slice(0, 3)
      return list.length ? `### Your priorities\n${list.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nStart with the first one: it unblocks the rest.` : 'Everything is up to date. This is a good time to prepare what comes next: "Find me new customers" or "Prepare LinkedIn posts".'
    },
    prospects: (p) => {
      const active = p.prospects.filter(x => !['customer', 'lost'].includes(x.stage))
      if (!active.length) return 'Your pipeline has no active prospect. Ask me "Find me new customers": I propose a plan, you approve it.'
      return `### Your active prospects\n\n| Prospect | Stage | Score | To do |\n|---|---|---|---|\n${active.slice(0, 6).map(x => `| ${x.name} | ${STAGES[x.stage]} | ${x.score ?? '—'} | ${x.stage === 'new' ? 'Make first contact' : x.stage === 'contacted' ? 'Follow up if no reply' : 'Send a proposal'} |`).join('\n')}\n\nSay "Prepare a follow-up" and I will handle the most advanced one. [See your customers](/pipeline)`
    },
    memory: p => `### What I know about ${p.name}\n- **Offer**: ${p.offer}${p.assumed.price ? '' : ` (${p.price})`}\n- **Customers**: ${p.assumed.segments ? 'to be specified' : lows(p.segments)}\n- **Competitors**: ${p.assumed.competitors ? 'to be specified' : all(p.competitors)}\n- **Advantages**: ${p.assumed.edge ? 'to be specified' : p.edge}\n\nThe context is **${p.completeness}%** complete.${p.missing.length ? `\n\n**Still missing**\n${p.missing.slice(0, 5).map(m => `- ${m}`).join('\n')}\n\n[Complete “My business”](/memory)` : ''}`,
    team: p => `### Your team\n${p.team.map(a => `- **${a.name}**: ${low(a.mission)}`).join('\n')}\n\nYou can adjust their instructions or add agents from [Agents](/agents).`,
    approvals: p => p.pendingApprovals.length ? `### Waiting for your approval\n${p.pendingApprovals.slice(0, 6).map((title, i) => `${i + 1}. ${title}`).join('\n')}\n\nStart with the first one: my opinion is shown next to each item. [Open “Approve and publish”](/approvals)` : 'Nothing is waiting for your approval right now. As soon as an agent prepares a post or an email, it appears in [Approve and publish](/approvals).',
    costs: 'In simulation nothing is billed: no AI model is called. With a real model, each run and its cost appear in [History and costs](/activity?tab=costs), and you choose the strategy (economy, balance, quality) in [Settings](/settings).',
    stage: (name, stage) => `Saved: **${name}** is now "${STAGES[stage] ?? stage}". [See your customers](/pipeline)`,
    indicator: (name, value) => `Saved: **${name}** = ${value}. The indicator is up to date on your [dashboard](/).`,
  },

  deliverables: {
    positioning: p => `**In short** — ${p.name} should put this first: ${low(p.edge)}.\n\n### The promise\n> For ${low(p.segments[0]!)}, the real problem is well known: ${pains(p)[0]}. ${p.name} answers it with a simple offer, "${p.offer}".\n\n### Messages per target\n\n| Target | What annoys them | What to tell them |\n|---|---|---|\n${p.segments.slice(0, 3).map((s, i) => `| ${s} | ${up(pains(p)[i % 3]!)} | ${[p.edge, `One single contact${near(p)}`, `A price announced up front: ${p.price}`][i % 3]} |`).join('\n')}\n\n### Proof to gather\n1. A two-sentence customer testimonial with the company name.\n2. A photo or a demonstration of the result.\n3. A figure you can prove (lead time, volume, satisfaction).\n\n### Decision to make\nKeep one main target for the next 30 days. My recommendation: **${p.segments[0]}**.`,
    market: p => `**In short** — start with **${p.segments[0]}**: the need is frequent and decisions are quick.\n\n### Targets compared\n\n| Target | Need | Access | Potential | Priority |\n|---|---|---|---|---|\n${p.segments.slice(0, 4).map((s, i) => `| ${s} | ${['●●●', '●●○', '●●○', '●○○'][i]} | ${['●●●', '●●○', '●○○', '●●○'][i]} | ${['●●○', '●●●', '●●○', '●○○'][i]} | ${i + 1} |`).join('\n')}\n\n### What triggers a purchase\n${pains(p).map(x => `- ${up(x)}`).join('\n')}\n\n### Where to find them${near(p)}\n1. Referrals from current customers: the most effective channel at the start.\n2. LinkedIn and local professional associations.\n3. A dedicated page on your site for searches such as "${low(p.offer)}${p.place ? ` ${p.place}` : ''}".\n\n### Hypothesis to test\nContact 10 prospects from the priority target and aim for 3 replies in two weeks.`,
    competitors: p => `**In short** — your competitors fight on price or volume. Your place is elsewhere: ${low(p.edge)}.\n\n### Comparison\n\n| Alternative | Strength | Weakness | Our answer |\n|---|---|---|---|\n${p.competitors.slice(0, 5).map((c, i) => `| ${c} | ${['Low prices and large capacity', 'Brand awareness', 'Proximity', 'Flexibility', 'Wide range'][i % 5]} | ${['Little personalisation', 'Slow to answer', 'Limited capacity', 'Uneven quality', 'Offer hard to read'][i % 5]} | ${[p.edge, 'Answer within 24 hours', 'Commit to consistency', `Show the price: ${p.price}`, 'A short, clear offer'][i % 5]} |`).join('\n')}\n\n### Three findings\n1. Nobody states their commitments clearly: writing them down sets you apart.\n2. The first reason to switch is concrete: ${pains(p)[0]}.\n3. A short trial reassures more than a discount.\n\n### To watch\nPrice changes and new services, once a month.`,
    prospects: (p, list) => `**In short** — ${count(list.length, 'prospect scored', 'prospects scored')} and added to your [customer list](/pipeline). The most promising: **${list[0]?.name}** (${list[0]?.score}/100).\n\n| Prospect | Target | Score | Likely need | Contact |\n|---|---|---|---|---|\n${list.map(d => `| ${d.name} | ${d.segment} | ${d.score} | ${up(d.need)} | ${up(d.contact)} |`).join('\n')}\n\n### How the score is calculated\nFit with your target (40), visible need (30), ease of access (20), size (10).\n\n### Suggested next steps\n1. Contact **${list[0]?.name}** this week.\n2. Keep ${list[1]?.name ? `**${list[1].name}**` : 'the others'} for the following week, after the first feedback.`,
    account: (p, d) => `**In short** — ${d.name} is a good match for your target "${d.segment}" (${d.score}/100). Suggested angle: ${d.need}.\n\n### Brief\n- **Size**: ${d.size}\n- **Location**: ${d.place || 'to be checked'}\n- **Contact**: ${d.contact}\n- **Likely need**: ${d.need}\n\n### What ${p.name} can bring\n- ${p.offer}\n- ${up(p.edge)}\n\n### Questions to ask\n1. How do you handle this today?\n2. What would make you change solution?\n3. Who decides, and at what time of year?\n\n### Risk\nA supplier already in place. Suggest a short trial rather than a full replacement.`,
    contentStrategy: p => `**In short** — publish twice a week, talking about your customers' problems before talking about yourself.\n\n### Three angles\n1. **The problem**: ${pains(p)[0]}.\n2. **Behind the scenes**: what makes your difference possible, ${low(p.edge)}.\n3. **The tip**: something useful, even for people who do not buy.\n\n### Two-week calendar\n\n| Day | Angle | Format |\n|---|---|---|\n| Tuesday | The problem | Short text and a question |\n| Thursday | Behind the scenes | Photo and story |\n| Next Tuesday | The tip | List of three points |\n| Next Thursday | A customer speaks | Short quote |\n\n### Rules\n- One idea per post, a single question at the end.\n- Answer each comment the same day.\n- Measure interactions three days later, then keep the angle that works.`,
    postNote: (p, post, channel) => `**In short** — the post "${post.title}" is ready for ${channel}. It awaits your decision in [Approve and publish](/approvals).\n\n### The choice\n- **Angle**: ${post.angle}\n- **Audience**: ${post.audience}\n- **Suggested time**: Tuesday or Thursday, between 8 and 9:30 am\n\n### After publishing\nAnswer the first comments within the hour, then record the results after three days.`,
    emailNote: (p, targets) => `**In short** — ${targets.length > 1 ? `the emails for ${all(targets.map(x => `**${x}**`))} are ready. They await` : `the email for **${targets[0]}** is ready. It awaits`} your decision in [Approve and publish](/approvals).\n\n### The choice\n- **Angle**: ${pains(p)[0]}\n- **Request**: a ten-minute talk, easy to accept\n- **Follow-up**: only one, five days later, with something new`,
    webPresence: p => `**In short** — a customer must understand within five seconds what you do, for whom, and how to reach you.\n\n### To fix first\n\n| Point | Why | Effort |\n|---|---|---|\n| Home page title: "${p.offer}${near(p)}" | It must say what you sell | Low |\n| Visible starting price (${p.price}) | It avoids off-budget requests | Low |\n| Up-to-date business listing | The first thing people see when looking for you | Low |\n| Two customer testimonials | They reassure before the first contact | Medium |\n\n### Then\nOne page per target: ${lows(p.segments.slice(0, 3))}.`,
    seo: p => `**In short** — target precise, local searches, where competition is low and buying intent is high.\n\n| Search | Intent | Page to create |\n|---|---|---|\n| ${low(p.offer)}${p.place ? ` ${low(p.place)}` : ''} | Purchase | Offer page |\n| ${low(p.segments[0]!)}: how to choose a supplier | Comparison | Guide |\n| ${low(p.offer)} price | Purchase | Pricing page |\n| ${low(p.competitors[0]!)} alternative | Comparison | Comparison page |\n\n### Technical checks\n1. A title and a description specific to each page.\n2. Pages displayed in under two seconds on mobile.\n3. Links between the offer, the prices and the contact page.\n\n### Measurement\nRecord clicks and position four weeks after going live.`,
    roadmap: p => `**In short** — ${p.goals.length ? `everything starts from the goal "${p.goals.find(g => g.status !== 'achieved')?.name ?? p.goals[0]!.name}"` : 'first set a numeric goal, then keep three workstreams at most'}.\n\n### Now (this month)\n${(p.openTasks.filter(x => x.horizon === 'now').slice(0, 3).map(x => `- ${x.title}`).join('\n')) || `- Choose the priority target: ${p.segments[0]}\n- Contact five prospects`}\n\n### Next\n${(p.openTasks.filter(x => x.horizon === 'next').slice(0, 3).map(x => `- ${x.title}`).join('\n')) || '- Publish twice a week\n- Collect two testimonials'}\n\n### Later\n${(p.openTasks.filter(x => x.horizon === 'later').slice(0, 2).map(x => `- ${x.title}`).join('\n')) || '- Automate results tracking'}\n\n### Decision rule\nA task that moves no goal forward goes to "Later".`,
    report: p => `**In short** — ${byStage(p, 'customer').length ? `${count(byStage(p, 'customer').length, 'customer signed', 'customers signed')}` : 'no customer signed yet'}, ${count(byStage(p, 'discussion').length, 'prospect in discussion', 'prospects in discussion')}.\n\n### Activity\n\n| Item | Total |\n|---|---|\n| Prospects tracked | ${p.prospects.length} |\n| Emails measured | ${p.results.emails} |\n| Replies | ${p.results.replies} |\n| Posts measured | ${p.results.posts} |\n| Interactions | ${p.results.interactions} |\n\n### Goals\n${p.goals.map(goalLine).join('\n') || '- No goal recorded'}\n\n### Next week\n${priorities(p).slice(0, 3).map((x, i) => `${i + 1}. ${x}`).join('\n') || '1. Set a numeric goal.'}`,
    budget: p => `**In short** — keep fixed costs low until sales of "${p.offer}" are regular.\n\n| Item | Suggested share | Note |\n|---|---|---|\n| Production and delivery | 45% | Track weekly |\n| Sales and communication | 20% | Direct contact first |\n| Tools | 10% | One tool per need, no more |\n| Reserve | 25% | Three months of costs over time |\n\n### Threshold to watch\nHow many sales at ${p.price} cover your monthly costs? Record that figure on your dashboard.`,
    pricing: p => `**In short** — keep a readable entry price (${p.price}) and create a tier above it for demanding customers.\n\n| Tier | For whom | Content |\n|---|---|---|\n| Discovery | New customers | Short trial, no commitment |\n| ${p.offer} | ${p.segments[0]} | The essentials, ${p.price} |\n| Custom | ${p.segments[1] ?? p.segments[0]} | Volume, dedicated contact, priority |\n\n### Suggested test\nShow all three tiers to the next five prospects and note which one they choose.`,
    tech: p => `**In short** — no urgent change. First secure whatever would stop ${p.name} in case of failure.\n\n### Points to check\n1. A backup tested at least once a quarter.\n2. Personal accounts and two-factor authentication.\n3. One tool per use: remove duplicates.\n\n### Next useful improvement\nConnect incoming requests to your pipeline so that no contact is lost.`,
    generic: (p, title, task) => `**In short** — here is a first piece of work on "${title}", based on what I know about ${p.name}.\n\n### Findings\n- Main target: ${p.segments[0]}\n- Their problem: ${pains(p)[0]}\n- Your strength: ${p.edge}\n\n### Recommendations\n1. Handle the most concrete request first: ${low(task.replace(/^#.*\n+/, '').split('\n')[0]!.slice(0, 160))}\n2. Test with three customers before going further.\n3. Set a date and one simple criterion to decide what comes next.`,
  },
  posts: [
    p => ({
      angle: 'the customer problem', title: 'What our customers tell us first', audience: p.segments[0]!,
      content: `${up(pains(p)[0])}.\n\nThis is the first thing we hear about from ${low(p.segments[0]!)}.\n\nNot the price. Not the competition. This.\n\nAt ${p.name}, we made a simple choice: ${low(p.edge)}.\n\nWhat it changes day to day:\n→ you know what to expect\n→ you have one single contact\n→ you know the price before you start\n\nWhat about you: what gets in the way most?`,
    }),
    p => ({
      angle: 'behind the scenes', title: 'What you do not see', audience: p.segments[0]!,
      content: `People often ask how we do it.\n\nThe answer fits in one sentence: ${low(p.edge)}.\n\nBehind it, there is a precise way of working:\n1. We listen before we suggest anything.\n2. We start small, to check that it fits.\n3. We adjust, then we keep the pace.\n\nNothing spectacular. But it is why our customers stay.`,
    }),
    p => ({
      angle: 'the useful tip', title: 'Three questions to ask before you choose', audience: p.segments[1] ?? p.segments[0]!,
      content: `Comparing several solutions? Ask these three questions before you decide:\n\n1. What happens the day something goes wrong?\n2. Who answers me, and how fast?\n3. Is the quoted price the price I pay?\n\nThe answers tell you more than any brochure.\n\nAt ${p.name}, we answer them in writing, before day one.\n\nWhich question would you add to the list?`,
    }),
    p => ({
      angle: 'the offer in plain words', title: `${p.offer}: what it changes`, audience: p.segments[0]!,
      content: `"${p.offer}": what does it actually mean?\n\n✔ Who it is for: ${lows(p.segments.slice(0, 2))}${near(p)}\n✔ What you gain: ${low(p.edge)}\n✔ How much: ${p.price}\n\nAnd if it is not right for you, we will tell you in the first conversation.`,
    }),
  ],
  article: p => ({ title: `${p.offer}: how to choose${near(p)}`, keyword: `${low(p.offer)}${p.place ? ` ${low(p.place)}` : ''}`, content: `# ${p.offer}: how to choose${near(p)}\n\nYou probably know the problem: ${pains(p)[0]}. Here is how to compare solutions without spending the week on it.\n\n## The three criteria that matter\n\n1. **Consistency.** Ask for examples, not promises.\n2. **Response time.** A good supplier answers the same day.\n3. **The full price.** Check what is included.\n\n## What ${p.name} offers\n\n${up(p.edge)}. Our "${p.offer}" is available at ${p.price}.\n\n## Frequently asked questions\n\n**Can I try before committing?** Yes, we always start small.\n\n**Who is it for?** ${all(p.segments.slice(0, 3))}.` }),
  email: (p, d) => ({
    title: `First contact: ${d.name}`,
    summary: `First contact with ${d.name} (${d.score}/100). The aim is to get a short conversation, not to sell by email.`,
    content: `Subject: ${d.name} and ${p.name}\n\nHello,\n\nI am writing because several of our customers had the same concern before working with us: ${d.need}.\n\n${p.name} offers a simple answer:\n- ${low(p.offer)};\n- ${low(p.edge)};\n- a price announced up front, from ${p.price}.\n\nIs this something you are dealing with at the moment?${d.score >= 85 ? ' I am free on Tuesday at 10 am or Thursday at 2 pm: ten minutes is enough.' : ''}\n\nBest regards,\nThe ${p.name} team`,
  }),
  followUp: (p, d) => ({
    title: `Follow-up: ${d.name}`,
    summary: `Short follow-up for ${d.name}, with an offer that is easy to accept.`,
    content: `Subject: Re: ${d.name} and ${p.name}\n\nHello,\n\nI am getting back to you briefly. To help you form an opinion without commitment, we offer a one-week trial of "${p.offer}".\n\nIf now is not the right time, just let me know and I will come back later.\n\nBest regards,\nThe ${p.name} team`,
  }),
  prospectSummary: d => `Fictitious company (simulation). Target "${d.segment}", ${d.size}${d.place ? `, ${d.place}` : ''}. Likely need: ${d.need}.`,
  competitorSummary: (p, name) => `An alternative your customers compare with ${p.name}. To complete: offer and price of "${name}".`,

  consolidate: {
    review: 'Complete work, based on the memory of the business.',
    title: 'Mission complete',
    none: 'deliverable ready.',
    waiting: 'Waiting for you',
    next: 'What comes next, in order',
    approvals: n => `**${count(n, 'item needs', 'items need')} your approval**: review, adjust, then approve. [Open “Approve and publish”](/approvals)`,
    prospects: names => `**${count(names.length, 'new prospect', 'new prospects')}** in your [customer list](/pipeline): ${all(names.slice(0, 4))}.`,
    steps: {
      publish: 'Approve what is ready in [Approve and publish](/approvals).',
      contact: 'Tell me "Prepare a first contact" to write to the best prospect.',
      time: 'Move time forward from the [dashboard](/) to see how the market reacts.',
      memory: 'Complete the [memory](/memory): the next deliverables will be more precise.',
      roadmap: 'Choose the next task in the [action plan](/tasks).',
    },
  },
  activation: p => ({
    goals: [
      { name: 'Clarify the positioning', metric: 'Validated value proposition', target: '1', deadline: '30 days' },
      { name: 'Get the first qualified prospects', metric: 'Qualified prospects', target: '20', deadline: '60 days' },
      { name: 'Sign new customers', metric: 'Customers signed', target: '3', deadline: '90 days' },
      { name: 'Build a regular presence', metric: 'Posts per week', target: '2', deadline: '90 days' },
    ],
    roadmap: [
      ...(p.missing.length ? [{ title: 'Complete the business context', description: `To specify: ${p.missing.slice(0, 3).join(', ').toLowerCase()}.`, horizon: 'now' as const, agents: [], priority: 1 }] : []),
      { title: 'Formalise the positioning', description: `Say in one sentence why people should choose ${p.name}.`, horizon: 'now', agents: ['product-strategist'], skill: 'positioning', priority: 1 },
      { title: 'Compare the competitors', description: `Offers, prices, strengths and weaknesses: ${all(p.competitors.slice(0, 3))}.`, horizon: 'now', agents: ['market-analyst'], skill: 'competitor-analysis', priority: 2 },
      { title: 'Find the first prospects', description: `A short, scored list: ${low(p.segments[0]!)}${near(p)}.`, horizon: 'now', agents: ['lead-researcher', 'account-analyst'], skill: 'prospect-research', priority: 2 },
      { title: 'Define the editorial line', description: 'Three angles and a publishing pace you can keep.', horizon: 'next', agents: ['content-strategist'], skill: 'content-strategy', priority: 2 },
      { title: 'Check the online presence', description: 'Website, business listing and social accounts: what a customer sees when looking for you.', horizon: 'next', agents: ['content-strategist', 'seo-specialist'], skill: 'web-presence-audit', priority: 3 },
      { title: 'Set up results tracking', description: 'A short weekly report based on your indicators.', horizon: 'later', agents: ['planner'], skill: 'weekly-report', priority: 3 },
    ],
    done: 'Here are the first goals and a work plan. Adjust them before activating.',
  }),
  review: p => [
    p.prospects.length && !p.results.emails
      ? { kind: 'opportunity', title: 'Your prospects are waiting for a first contact', detail: `${count(p.prospects.length, 'prospect is', 'prospects are')} in the pipeline and no email has been measured yet. Start with ${p.prospects[0]!.name}.`, why: 'A qualified prospect loses value when not contacted within the month.' }
      : { kind: 'opportunity', title: `A dedicated page for the target "${p.segments[1] ?? p.segments[0]}"`, detail: 'This target has no content or offer that speaks to it directly yet.', why: 'Your content mostly addresses the first target.' },
    p.assumed.edge
      ? { kind: 'risk', title: 'What sets you apart is not written anywhere', detail: 'Without a clear advantage, messages look like those of competitors. Answer the question about your advantages in the memory.', why: 'The memory has no answer about your advantages.' }
      : { kind: 'improvement', title: 'Put your advantage first', detail: `"${up(p.edge)}" should appear at the top of the home page and of every email.`, why: 'It is the one argument your competitors cannot copy.' },
  ],
  reviewDone: 'Review complete: my findings are saved in the advice page.',
  advice: {
    ready: {
      post: { summary: 'Ready to publish: the message starts from the customer, stays concrete and ends with a question.', points: [{ kind: 'ok', text: 'The tone is measured and the text reads in under a minute.' }, { kind: 'ok', text: 'The closing question invites comments.' }, { kind: 'tip', text: 'Answer the first comments within the hour.' }] },
      email: { summary: 'Ready to send: the email is about the recipient and offers two times that are easy to accept.', points: [{ kind: 'ok', text: 'One topic, one request.' }, { kind: 'ok', text: 'Two specific times.' }, { kind: 'warn', text: 'Check the recipient’s name and your calendar before sending.' }] },
    },
    post: (p, content) => ({
      summary: 'The message is clear and talks about the customer before talking about you. It lacks a closing question, which is what triggers comments.',
      points: [{ kind: 'ok', text: 'The tone is measured and the text reads in under a minute.' }, { kind: 'warn', text: 'Check that every commitment mentioned is truly kept today.' }, { kind: 'tip', text: 'Add one precise question at the end.' }],
      suggestion: `${content.trim()}\n\nWhat would save you the most time right now${p.b2b ? ' in your company' : ''}?`,
    }),
    email: (_p, content) => ({
      summary: 'The email is short and centred on the recipient. Suggesting a date would make it easier to accept.',
      points: [{ kind: 'ok', text: 'One topic, one request.' }, { kind: 'warn', text: 'Check the name of the recipient before sending.' }, { kind: 'tip', text: 'Suggest two precise slots rather than an open question.' }],
      suggestion: content.replace(/\n\n(Best regards)/, '\n\nI am available on Tuesday at 10 am or Thursday at 2 pm: ten minutes are enough.\n\n$1'),
    }),
    deal: {
      summary: 'This order fits your offer and your target. Confirming moves the prospect to "Customer" and updates your goals.',
      points: [{ kind: 'ok', text: 'The prospect replied positively and a conversation took place.' }, { kind: 'tip', text: 'Ask for a short testimonial in a month.' }],
    },
    other: {
      summary: 'The proposal is consistent with what I know about your business. The decision is yours.',
      points: [{ kind: 'ok', text: 'No contradiction with the memory.' }, { kind: 'warn', text: 'Read the names and figures again before approving.' }],
    },
    question: 'The memory does not hold the answer. Here is a common example from your industry, to correct in your own words.',
    questionTip: 'Even a short answer helps the agents. You can complete it later.',
    done: 'Opinion saved.',
  },
}
