import { Bot, FileChartColumn, Gauge, Mail, Megaphone, Search, UserSearch, Workflow } from 'lucide-vue-next'
import { intlLocale } from '~/i18n'

// Vocabulaire partagé des routines : icônes et noms des étapes, rythme en toutes lettres.

/** Types d'étapes proposés, dans l'ordre du menu d'ajout. */
export const ROUTINE_STEPS = ['research', 'prospects', 'email', 'post', 'custom', 'workflow', 'collect', 'report'] as const
export type RoutineStepKind = (typeof ROUTINE_STEPS)[number]
export const STEP_ICONS: Record<string, any> = { research: Search, prospects: UserSearch, email: Mail, post: Megaphone, custom: Bot, workflow: Workflow, collect: Gauge, report: FileChartColumn }

/** Type affiché d'une étape : celui du travail confié, ou celui de l'étape elle-même. */
export function stepKind(step: { type: string, kind?: string }): string {
  return step.type === 'agent' ? step.kind || 'custom' : step.type
}

export function useRoutines() {
  const { t, locale } = useI18n()
  const weekdays = computed(() => {
    void locale.value
    return Array.from({ length: 7 }, (_, i) => new Date(2024, 0, i + 1).toLocaleDateString(intlLocale(), { weekday: 'long' }))
  })
  const time = (hour: number) => new Date(2024, 0, 1, hour).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' })

  /** « Chaque lundi à 08:00 » */
  function rhythm(routine: { every: string, day: number, hour: number }): string {
    if (routine.every === 'manual') return t('routines.rhythm.manual')
    const at = time(routine.hour)
    if (routine.every === 'day') return t('routines.rhythm.day', { time: at })
    if (routine.every === 'week') return t('routines.rhythm.week', { day: weekdays.value[routine.day - 1] ?? '', time: at })
    return routine.day >= 29 ? t('routines.rhythm.monthEnd', { time: at }) : routine.day === 1 ? t('routines.rhythm.monthStart', { time: at }) : t('routines.rhythm.month', { day: routine.day, time: at })
  }

  /** Pour qui : le business courant, tous, ou leurs noms. */
  function scope(routine: { scope: string, businesses: { name: string }[] }): string {
    if (routine.scope === 'business') return routine.businesses[0]?.name ?? ''
    if (routine.scope === 'all') return t('routines.scope.allCount', { n: routine.businesses.length }, routine.businesses.length)
    return routine.businesses.map(b => b.name).join(', ')
  }
  return { weekdays, time, rhythm, scope }
}
