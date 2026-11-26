import { getSetting, setSetting } from '../db'
import { uiLocale } from '../i18n'
import { checkForUpdates, installVersion, restartServer, updateJob, updateStatus } from '../updates'
import { h, type Router } from './helpers'

export function registerUpdates(r: Router): void {
  // Version installée, dernière version publiée, façon de mettre à jour, nouveautés.
  r.get('/updates', h(() => updateStatus(uiLocale())))

  r.post('/updates/check', h(async () => {
    await checkForUpdates()
    return updateStatus(uiLocale())
  }))

  // Vérification automatique (une fois par jour) : activée par défaut.
  r.put('/updates/settings', h(async ({ body }) => {
    if (typeof body.auto === 'boolean') await setSetting('updates.auto', body.auto)
    return updateStatus(uiLocale())
  }))

  // Installation dans le workspace (dernière version, ou version précédente pour revenir en arrière).
  r.post('/updates/install', h(({ body }) => installVersion(String(body.version ?? ''))))

  r.get('/updates/job', h(() => updateJob()))

  r.post('/updates/restart', h(async () => {
    await restartServer()
    return { restarting: true }
  }))

  // Bandeau « Operia a été mis à jour » : affiché jusqu'à ce qu'il soit fermé.
  r.post('/updates/dismiss', h(async () => {
    const updated = await getSetting<Record<string, unknown> | null>('updates.updatedFrom', null)
    if (updated) await setSetting('updates.updatedFrom', { ...updated, seen: true })
    return { ok: true }
  }))
}
