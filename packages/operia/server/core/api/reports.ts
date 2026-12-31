import { setResponseHeaders } from 'h3'
import { db } from '../db'
import { emit } from '../bus'
import { fail, uiLocale } from '../i18n'
import { requireFeature } from '../license'
import { htmlToPdf, pdfBrowser } from '../pdf'
import { savedBrand, saveReportBrand } from '../report-brand'
import { brandPreview, createReport, listReports, refreshReport, reportHtml, reportView, updateReport } from '../reports'
import { h, type Router } from './helpers'

/** Rapports d'activité : création, textes, aperçu, PDF et marque de l'agence. */
export function registerReports(r: Router): void {
  r.get('/reports', h(async ({ business }) => ({ items: await listReports((await business()).id), pdf: Boolean(pdfBrowser()) })))

  r.post('/reports', h(async ({ business, body }) => createReport((await business()).id, body)))

  r.get('/reports/:id', h(async ({ param }) => ({ ...reportView(await db().report.findUniqueOrThrow({ where: { id: param('id') } })), pdf: Boolean(pdfBrowser()) })))

  r.patch('/reports/:id', h(async ({ param, body }) => updateReport(param('id'), body)))

  r.post('/reports/:id/refresh', h(async ({ param }) => refreshReport(param('id'))))

  r.delete('/reports/:id', h(async ({ param }) => {
    const report = await db().report.delete({ where: { id: param('id') } })
    await emit('report.deleted', { id: report.id, title: report.title }, { businessId: report.businessId, actor: 'user' })
  }))

  // Marque : la même pour tous les business.
  r.get('/report-brand', h(() => savedBrand()))

  r.put('/report-brand', h(async ({ body }) => {
    const brand = await saveReportBrand(body)
    for (const business of await db().business.findMany({ select: { id: true } })) await emit('report.brand_updated', {}, { businessId: business.id, actor: 'user' })
    return brand
  }))

  /** Exemple avec les réglages en cours de saisie, dans la langue de l'interface. */
  r.post('/report-brand/preview', h(({ body }) => ({ html: brandPreview(body, uiLocale()) })))

  /** Le document lui-même : une page autonome, sans script. */
  r.get('/reports/:id/view', h(async ({ event, param }) => {
    const { html } = await reportHtml(param('id'))
    setResponseHeaders(event, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': 'default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; frame-ancestors \'self\'',
      'cache-control': 'no-store',
    })
    return html
  }))

  r.get('/reports/:id/pdf', h(async ({ event, param }) => {
    await requireFeature('pdf')
    const { html, title } = await reportHtml(param('id'))
    const pdf = await htmlToPdf(html).catch((error) => {
      console.error('[pdf]', error)
      return fail('reports.pdfFailed')
    })
    const name = `${title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.pdf`
    setResponseHeaders(event, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="report.pdf"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'cache-control': 'no-store',
    })
    return pdf
  }))
}
