import { seedReference } from '../boot'
import { t } from '../i18n'
import { describeDatabase, switchDatabase, testDatabase, transferStatus, type TestResult } from '../transfer'
import { h, type Router } from './helpers'

const withMessage = (result: TestResult) => ({
  ...result,
  message: result.error ? t(`database.errors.${result.error.code}`, result.error.params) : '',
})

export function registerDatabase(r: Router): void {
  // Base en cours d'utilisation (jamais de mot de passe) et transfert éventuel.
  r.get('/database', h(async () => ({ ...(await describeDatabase()), transfer: transferStatus() })))

  r.get('/database/transfer', h(() => transferStatus()))

  // Test d'une autre base : connexion, version, contenu ; rien n'est écrit.
  r.post('/database/test', h(async ({ body }) => withMessage(await testDatabase(String(body.url ?? '')))))

  // Copie des données vers une base vide (copy) ou utilisation d'une base Operia existante (use).
  r.post('/database/switch', h(async ({ body }) => {
    const mode = body.mode === 'use' ? 'use' : 'copy'
    return switchDatabase(String(body.url ?? ''), mode, seedReference)
  }))
}
