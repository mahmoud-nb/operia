import tailwindcss from '@tailwindcss/vite'

// Operia est une application locale : SPA servie par Nitro, API sur le même port.
export default defineNuxtConfig({
  compatibilityDate: '2026-01-01',
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      title: 'Operia',
      htmlAttrs: { lang: 'fr' },
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  nitro: {
    // Le catalogue (agents, skills, templates…) et les migrations SQL sont embarqués
    // dans le serveur : ils voyagent avec le paquet npm.
    serverAssets: [
      { baseName: 'catalog', dir: './catalog' },
      { baseName: 'migrations', dir: './prisma/migrations' },
    ],
  },
  typescript: {
    strict: true,
  },
})
