// PDF d'un rapport : fabriqué par le serveur avec le navigateur installé, sinon par la
// fenêtre d'impression (« Enregistrer au format PDF »).
export function useReportPdf() {
  const { toast } = useApp()
  const { t } = useI18n()
  const making = ref('')

  /** Télécharge le PDF ; faux si le serveur n'a pas pu le fabriquer. */
  async function download(id: string): Promise<boolean> {
    making.value = id
    try {
      const response = await fetch(`/api/reports/${id}/pdf`)
      if (!response.ok) {
        toast((await response.json().catch(() => null))?.message ?? t('app.unexpectedError'), 'error')
        return false
      }
      const name = decodeURIComponent(response.headers.get('content-disposition')?.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? 'report.pdf')
      const url = URL.createObjectURL(await response.blob())
      const link = Object.assign(document.createElement('a'), { href: url, download: name })
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      toast(t('reports.downloaded', { name }), 'success')
      return true
    }
    catch {
      toast(t('app.unexpectedError'), 'error')
      return false
    }
    finally {
      making.value = ''
    }
  }
  return { making, download }
}
