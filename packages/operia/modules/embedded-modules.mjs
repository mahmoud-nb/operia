// Branche le relevé des paquets fondus dans le code compilé, pour les mentions de licence.
import { defineNuxtModule } from 'nuxt/kit'
import { clearRecords, recordModules } from '../scripts/embedded-modules.mjs'

export default defineNuxtModule({
  meta: { name: 'operia-embedded-modules' },
  setup(_options, nuxt) {
    if (nuxt.options.dev || nuxt.options._prepare) return
    clearRecords()
    nuxt.hook('vite:extendConfig', (config, { isClient }) => {
      if (isClient) config.plugins.push(recordModules('browser'))
    })
    nuxt.hook('nitro:init', (nitro) => {
      nitro.hooks.hook('rollup:before', (_nitro, config) => { config.plugins.push(recordModules('server')) })
    })
  },
})
