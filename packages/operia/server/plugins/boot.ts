import { prepareAccess } from '../core/access'
import { boot } from '../core/boot'

export default defineNitroPlugin(() => {
  prepareAccess()
  boot().catch(error => console.error('[operia] startup failed', error))
})
