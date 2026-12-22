import type en from '../en/chat'

export default {
  chat: {
    suggestions: [
      'أريد إيجاد عملاء جدد لمنتجي.',
      'حضّر منشورات LinkedIn لهذا الأسبوع.',
      'حلّل منافسيّ.',
      'كيف أقدّم نفسي بشكل أفضل على الويب؟',
    ],
    contextual: { talking: 'أعدّ رسالة متابعة إلى {name}.', contact: 'أعدّ أول تواصل مع {name}.', goal: 'كيف أتدارك هدف «{name}»؟' },
    conversations: 'المحادثات',
    planProposed: 'اقتُرحت خطة: وافق عليها في المحادثة.',
    working: 'قيد العمل',
    new: 'محادثة جديدة',
    workflows: 'مسارات العمل',
    emptyTitle: 'ماذا تريد أن تنجز؟',
    emptyText: 'يفهم المنسّق طلبك، ويحضّر خطة، ويكلّف بها الوكلاء المتخصصين. لا يبدأ أي شيء دون موافقتك.',
    planBy: 'خطة يقترحها المنسّق',
    missionSummary: 'اكتملت المهمة — الخلاصة',
    thinking: 'المنسّق يفكّر…',
    placeholder: "اكتب إلى المنسّق…",
    keys: "Enter للإرسال، وShift+Enter لسطر جديد",
    inputLabel: 'رسالة إلى المنسّق',
    send: 'إرسال',
    steps: 'الخطوات',
    preparePlan: 'تحضير الخطة',
  },
} satisfies typeof en
