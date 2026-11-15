import { boot } from '../core/boot'

export default defineNitroPlugin(() => {
  boot().catch(error => console.error('[operia] démarrage impossible', error))
})
