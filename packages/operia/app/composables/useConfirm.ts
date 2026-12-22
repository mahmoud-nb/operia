// Confirmation dans le style de l'interface : `if (!(await confirm({ … }))) return`.
// Une seule fenêtre pour toute l'application (voir ConfirmDialog.vue, dans la mise en page).

export interface ConfirmOptions {
  title: string
  text?: string
  /** Libellé du bouton d'action : un verbe précis (« Supprimer la tâche »). */
  label: string
  danger?: boolean
}

let answer: ((value: boolean) => void) | null = null

export function useConfirm() {
  const request = useState<ConfirmOptions | null>('ui.confirm', () => null)

  function confirm(options: ConfirmOptions): Promise<boolean> {
    answer?.(false)
    request.value = options
    return new Promise((resolve) => { answer = resolve })
  }
  function settle(value: boolean) {
    request.value = null
    answer?.(value)
    answer = null
  }
  return { request, confirm, settle }
}
