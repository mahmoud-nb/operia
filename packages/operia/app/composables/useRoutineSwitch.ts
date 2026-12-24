// Activer une routine, c'est accepter qu'elle consomme des tokens sans autre question :
// la confirmation dit ce qui va se passer, pour qui et à quel rythme.
export function useRoutineSwitch() {
  const { t } = useI18n()
  const { confirm } = useConfirm()
  const { rhythm, scope } = useRoutines()

  function confirmEnable(routine: any): Promise<boolean> {
    const agents = routine.steps.some((step: any) => ['agent', 'workflow'].includes(step.type))
    return confirm({
      title: t('routines.enable.title', { name: routine.name }),
      text: [t('routines.enable.when', { rhythm: rhythm(routine), scope: scope(routine) }), t(agents ? 'routines.enable.cost' : 'routines.enable.free'), t('routines.enable.safe')].join(' '),
      label: t('routines.enable.label'),
    })
  }
  return { confirmEnable }
}
