import type { DraftProspect, Profile } from './types'

// Ce que le marché simulé écrit dans le business (langue de travail) : demandes
// entrantes, commandes à confirmer, notes de résultats, et le business de démonstration.

export interface Story {
  named: (d: DraftProspect) => string
  inbound: (d: DraftProspect, post: string) => string
  deal: (p: Profile, name: string, amount: string) => { title: string, summary: string, content: string, checks: string[] }
  dealNote: (amount: string) => string
  notes: { post: string, page: string, meeting: string, positive: string, neutral: string, negative: string, silent: string, kpi: string }
  demo: {
    name: string
    tagline: string
    activity: string
    country: string
    values: string
    offers: { type: 'offer' | 'service', name: string, summary: string, price: string }[]
    segments: { name: string, summary: string }[]
    competitors: { name: string, summary: string }[]
    tools: { type: 'tool' | 'channel', name: string }[]
    market: string
    processes: string
    /** Réponses déjà données, comme si l'utilisateur avait suivi le parcours. */
    answers: { customers: string, competitors: string, pricing: string, edge: string }
    sent: string
    published: string
    decision: { title: string, context: string, decision: string }
    /** Demande de l'utilisateur à l'origine de chaque mission. */
    requests: { acquisition: string, followup: string, content: string }
  }
}

export const stories: Record<'en' | 'fr' | 'ar', Story> = {
  fr: {
    named: d => `Fiche préparée en simulation, à vérifier. Cible « ${d.segment} ». Besoin probable : ${d.need}.`,
    inbound: (d, post) => `Demande entrante fictive (simulation), reçue après « ${post} ». Cible « ${d.segment} », ${d.size}. Besoin exprimé : ${d.need}.`,
    deal: (p, name, amount) => ({
      title: `${name} veut passer commande`,
      summary: `${name} accepte votre proposition : « ${p.offer} », ${amount}. Confirmez pour en faire un client.`,
      content: `Bonjour,\n\nMerci pour nos échanges. Nous souhaitons démarrer avec « ${p.offer} », pour ${amount}.\n\nPouvez-vous nous confirmer la date de début ?\n\n${name}`,
      checks: ['La demande correspond à une offre existante', 'Le tarif est celui de votre mémoire', 'Commande fictive (simulation)'],
    }),
    dealNote: amount => `Commande confirmée : ${amount} (simulation)`,
    notes: {
      post: 'Réactions simulées', page: 'Trafic simulé',
      meeting: 'Réponse simulée : intéressé, rendez-vous fixé', positive: 'Réponse simulée : intéressé, demande plus de détails', neutral: 'Réponse simulée : pas maintenant, à recontacter', negative: 'Réponse simulée : non intéressé', silent: 'Aucune réponse (simulation)', kpi: 'Valeur simulée',
    },
    demo: {
      name: 'Atelier Levain (démo)',
      tagline: 'Le pain du matin, livré avant le premier café',
      activity: 'Boulangerie artisanale bio qui livre chaque matin les restaurants, hôtels et bureaux de Lyon.',
      country: 'France',
      values: 'Régularité, produits locaux, parole tenue',
      offers: [
        { type: 'offer', name: 'Livraison quotidienne sur abonnement', summary: 'Pain et viennoiseries bio livrés six jours sur sept, quantités modifiables la veille avant 18 h.', price: '480 € par mois' },
        { type: 'offer', name: 'Corbeille du vendredi', summary: 'Assortiment pour les équipes de bureau, livré chaque vendredi matin avec les étiquettes d’allergènes.', price: '95 € par semaine' },
        { type: 'service', name: 'Pains sur mesure', summary: 'Recette, format et étiquetage mis au point avec le chef, à partir de vingt pièces par jour.', price: '620 € par mois' },
      ],
      segments: [
        { name: 'Restaurants indépendants', summary: 'De 20 à 60 couverts, une carte courte, un chef attentif à l’origine des produits.' },
        { name: 'Hôtels de 20 à 80 chambres', summary: 'Petit déjeuner servi tous les jours, besoin de régularité avant 7 h.' },
        { name: 'Bureaux et espaces de travail', summary: 'Équipes de 15 à 100 personnes, commandes hebdomadaires.' },
      ],
      competitors: [
        { name: 'Grossistes alimentaires', summary: 'Prix bas et grande capacité, mais produits surgelés et peu de souplesse.' },
        { name: 'Boulangeries industrielles', summary: 'Livraison large, qualité constante, aucune personnalisation.' },
        { name: 'Boulangeries de quartier', summary: 'Bons produits, mais pas de livraison régulière avant l’ouverture.' },
      ],
      tools: [{ type: 'channel', name: 'LinkedIn' }, { type: 'channel', name: 'Instagram' }, { type: 'tool', name: 'Tableur de commandes' }],
      market: '## Ce qui nous distingue\nLevain naturel, farines locales, livraison avant 7 h et commandes modifiables la veille jusqu’à 18 h. Les concurrents livrent plus tard ou n’acceptent plus de changement après midi.',
      processes: '## Une commande, du premier contact à la livraison\n1. Réponse sous 24 heures avec un tarif.\n2. Semaine d’essai.\n3. Abonnement, avec un point chaque mois.\n\n## Communication\nTon direct et chaleureux, vouvoiement, pas de superlatifs, jamais de promesse chiffrée sans preuve.',
      answers: {
        customers: 'Restaurants indépendants, hôtels de 20 à 80 chambres et bureaux de Lyon. Ils veulent un pain régulier, livré avant 7 h.',
        competitors: 'Grossistes alimentaires, boulangeries industrielles et boulangeries de quartier.',
        pricing: 'Abonnement quotidien à 480 € par mois, corbeille du vendredi à 95 € par semaine, pains sur mesure à 620 € par mois.',
        edge: 'Levain naturel, farines locales, livraison avant 7 h et commandes modifiables la veille jusqu’à 18 h.',
      },
      sent: 'Envoyé (simulation)', published: 'Publié (simulation)',
      decision: { title: 'Commencer par les restaurants indépendants', context: 'Trois cibles possibles, peu de temps pour prospecter.', decision: 'Se concentrer sur les restaurants pendant 60 jours, puis élargir aux hôtels.' },
      requests: { acquisition: 'Trouve-moi de nouveaux clients', followup: 'Relance les prospects qui n’ont pas répondu', content: 'Prépare une semaine de contenus' },
    },
  },
  en: {
    named: d => `Brief prepared in simulation, to be checked. Target "${d.segment}". Likely need: ${d.need}.`,
    inbound: (d, post) => `Fictitious inbound request (simulation), received after "${post}". Target "${d.segment}", ${d.size}. Stated need: ${d.need}.`,
    deal: (p, name, amount) => ({
      title: `${name} wants to place an order`,
      summary: `${name} accepts your proposal: "${p.offer}", ${amount}. Confirm to turn them into a customer.`,
      content: `Hello,\n\nThank you for our conversations. We would like to start with "${p.offer}", for ${amount}.\n\nCould you confirm the start date?\n\n${name}`,
      checks: ['The request matches an existing offer', 'The price is the one in your memory', 'Fictitious order (simulation)'],
    }),
    dealNote: amount => `Order confirmed: ${amount} (simulation)`,
    notes: {
      post: 'Simulated reactions', page: 'Simulated traffic',
      meeting: 'Simulated reply: interested, meeting booked', positive: 'Simulated reply: interested, asks for details', neutral: 'Simulated reply: not now, contact again later', negative: 'Simulated reply: not interested', silent: 'No reply (simulation)', kpi: 'Simulated value',
    },
    demo: {
      name: 'Risewell Bakery (demo)',
      tagline: 'Morning bread, delivered before the first coffee',
      activity: 'Organic artisan bakery that delivers restaurants, hotels and offices in Bristol every morning.',
      country: 'United Kingdom',
      values: 'Consistency, local produce, promises kept',
      offers: [
        { type: 'offer', name: 'Daily delivery subscription', summary: 'Organic bread and pastries delivered six days a week, quantities can change until 6 pm the day before.', price: '£420 per month' },
        { type: 'offer', name: 'Friday basket', summary: 'An assortment for office teams, delivered every Friday morning with allergen labels.', price: '£85 per week' },
        { type: 'service', name: 'Custom breads', summary: 'Recipe, size and labelling designed with the chef, from twenty pieces a day.', price: '£540 per month' },
      ],
      segments: [
        { name: 'Independent restaurants', summary: '20 to 60 seats, a short menu, a chef who cares about where products come from.' },
        { name: 'Hotels with 20 to 80 rooms', summary: 'Breakfast served every day, need for consistency before 7 am.' },
        { name: 'Offices and coworking spaces', summary: 'Teams of 15 to 100 people, weekly orders.' },
      ],
      competitors: [
        { name: 'Food wholesalers', summary: 'Low prices and large capacity, but frozen products and little flexibility.' },
        { name: 'Industrial bakeries', summary: 'Wide delivery area, steady quality, no personalisation.' },
        { name: 'Neighbourhood bakeries', summary: 'Good products, but no regular delivery before opening time.' },
      ],
      tools: [{ type: 'channel', name: 'LinkedIn' }, { type: 'channel', name: 'Instagram' }, { type: 'tool', name: 'Order spreadsheet' }],
      market: '## What sets us apart\nNatural sourdough, local flour, delivery before 7 am and orders that can change until 6 pm the day before. Competitors deliver later or refuse changes after midday.',
      processes: '## An order, from first contact to delivery\n1. Answer within 24 hours with a price.\n2. Trial week.\n3. Subscription, with a monthly review.\n\n## Communication\nDirect and warm tone, no superlatives, never a figure without proof.',
      answers: {
        customers: 'Independent restaurants, hotels with 20 to 80 rooms and offices in Bristol. They want consistent bread, delivered before 7 am.',
        competitors: 'Food wholesalers, industrial bakeries and neighbourhood bakeries.',
        pricing: 'Daily subscription at £420 per month, Friday basket at £85 per week, custom breads at £540 per month.',
        edge: 'Natural sourdough, local flour, delivery before 7 am and orders that can change until 6 pm the day before.',
      },
      sent: 'Sent (simulation)', published: 'Published (simulation)',
      decision: { title: 'Start with independent restaurants', context: 'Three possible targets, little time for prospecting.', decision: 'Focus on restaurants for 60 days, then extend to hotels.' },
      requests: { acquisition: 'Find me new customers', followup: 'Follow up with the prospects who have not replied', content: 'Prepare a week of content' },
    },
  },
  ar: {
    named: d => `بطاقة أُعدّت في وضع المحاكاة ويجب التحقق منها. الفئة «${d.segment}». الحاجة المحتملة: ${d.need}.`,
    inbound: (d, post) => `طلب وارد خيالي (محاكاة) بعد «${post}». الفئة «${d.segment}»، ${d.size}. الحاجة المعبَّر عنها: ${d.need}.`,
    deal: (p, name, amount) => ({
      title: `${name} يريد تقديم طلب`,
      summary: `يقبل ${name} اقتراحك: «${p.offer}»، ${amount}. أكّد ليصبح عميلًا.`,
      content: `مرحبًا،\n\nشكرًا على حديثنا. نود البدء بـ«${p.offer}» مقابل ${amount}.\n\nهل يمكنكم تأكيد تاريخ البداية؟\n\n${name}`,
      checks: ['الطلب يطابق عرضًا موجودًا', 'السعر هو المسجل في ذاكرتك', 'طلب خيالي (محاكاة)'],
    }),
    dealNote: amount => `تأكيد الطلب: ${amount} (محاكاة)`,
    notes: {
      post: 'تفاعلات محاكاة', page: 'زيارات محاكاة',
      meeting: 'رد محاكى: مهتم وحُدد موعد', positive: 'رد محاكى: مهتم ويطلب التفاصيل', neutral: 'رد محاكى: ليس الآن، التواصل لاحقًا', negative: 'رد محاكى: غير مهتم', silent: 'لا رد (محاكاة)', kpi: 'قيمة محاكاة',
    },
    demo: {
      name: 'مخبز السنابل (عرض)',
      tagline: 'خبز الصباح يصل قبل أول فنجان قهوة',
      activity: 'مخبز حرفي عضوي يوصل الخبز كل صباح لفائدة مطاعم وفنادق ومكاتب في الرباط.',
      country: 'المغرب',
      values: 'الانتظام، منتجات محلية، الوفاء بالوعد',
      offers: [
        { type: 'offer', name: 'اشتراك التوصيل اليومي', summary: 'خبز ومعجنات عضوية تُسلَّم ستة أيام في الأسبوع، مع إمكانية تعديل الكميات في اليوم السابق.', price: '4200 درهم / شهر' },
        { type: 'offer', name: 'سلة الجمعة', summary: 'تشكيلة لفرق المكاتب تُسلَّم صباح كل جمعة مع بيان مسببات الحساسية.', price: '850 درهم' },
        { type: 'service', name: 'خبز حسب الطلب', summary: 'وصفة وحجم وتغليف بالاتفاق مع الطاهي، ابتداءً من عشرين قطعة في اليوم.', price: '5400 درهم / شهر' },
      ],
      segments: [
        { name: 'مطاعم مستقلة', summary: 'من 20 إلى 60 مقعدًا، قائمة قصيرة وطاهٍ يهتم بمصدر المنتجات.' },
        { name: 'فنادق من 20 إلى 80 غرفة', summary: 'فطور يومي وحاجة إلى الانتظام قبل السابعة صباحًا.' },
        { name: 'مكاتب ومساحات عمل', summary: 'فرق من 15 إلى 100 شخص، طلبات أسبوعية.' },
      ],
      competitors: [
        { name: 'تجار الجملة', summary: 'أسعار منخفضة وقدرة كبيرة، لكن منتجات مجمدة ومرونة قليلة.' },
        { name: 'المخابز الصناعية', summary: 'توزيع واسع وجودة ثابتة دون أي تخصيص.' },
        { name: 'مخابز الحي', summary: 'منتجات جيدة دون توصيل منتظم قبل الافتتاح.' },
      ],
      tools: [{ type: 'channel', name: 'LinkedIn' }, { type: 'channel', name: 'Instagram' }, { type: 'tool', name: 'جدول الطلبات' }],
      market: '## ما يميزنا\nخميرة طبيعية ودقيق محلي وتوصيل قبل السابعة صباحًا وطلبات قابلة للتعديل حتى السادسة مساءً من اليوم السابق. المنافسون يوصلون متأخرًا أو يرفضون التعديل بعد الظهر.',
      processes: '## الطلب من أول تواصل إلى التسليم\n1. الرد خلال 24 ساعة مع السعر.\n2. أسبوع تجربة.\n3. اشتراك مع مراجعة شهرية.\n\n## التواصل\nنبرة مباشرة وودية دون مبالغة، ولا أرقام دون دليل.',
      answers: {
        customers: 'مطاعم مستقلة، فنادق من 20 إلى 80 غرفة، مكاتب في الرباط. يريدون خبزًا منتظمًا يصل قبل السابعة صباحًا.',
        competitors: 'تجار الجملة، المخابز الصناعية، مخابز الحي.',
        pricing: 'اشتراك يومي بسعر 4200 درهم / شهر، سلة الجمعة بسعر 850 درهم، خبز حسب الطلب بسعر 5400 درهم / شهر.',
        edge: 'خميرة طبيعية ودقيق محلي وتوصيل قبل السابعة صباحًا وطلبات قابلة للتعديل حتى مساء اليوم السابق.',
      },
      sent: 'أُرسلت (محاكاة)', published: 'نُشر (محاكاة)',
      decision: { title: 'البدء بالمطاعم المستقلة', context: 'ثلاث فئات ممكنة ووقت قليل للبحث عن العملاء.', decision: 'التركيز على المطاعم لمدة 60 يومًا ثم التوسع إلى الفنادق.' },
      requests: { acquisition: 'ابحث لي عن عملاء جدد', followup: 'تابع العملاء المحتملين الذين لم يردّوا', content: 'حضّر أسبوعًا من المحتوى' },
    },
  },
}

export const storyOf = (language: string): Story => stories[language as 'en' | 'fr' | 'ar'] ?? stories.en
