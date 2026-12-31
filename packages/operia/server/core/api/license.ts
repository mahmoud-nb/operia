import { emit } from '../bus'
import { chooseBusinesses, installLicense, licenseView, removeLicense } from '../license'
import { h, type Router } from './helpers'

/** Licence commerciale : installation, retrait et business couverts. */
export function registerLicense(r: Router): void {
  r.get('/license', h(() => licenseView()))

  r.put('/license', h(async ({ body }) => {
    const { jti, plan } = installLicense(body.token)
    await emit('license.installed', { id: jti, plan }, { actor: 'user' })
    return licenseView()
  }))

  r.delete('/license', h(async () => {
    removeLicense()
    await emit('license.removed', {}, { actor: 'user' })
    return licenseView()
  }))

  r.put('/license/businesses', h(async ({ body }) => {
    await chooseBusinesses(body.ids)
    await emit('license.businesses', {}, { actor: 'user' })
    return licenseView()
  }))
}
