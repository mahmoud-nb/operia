import tailwindcss from '@tailwindcss/vite'

// Operia est une application locale : SPA servie par Nitro, API sur le même port.
export default defineNuxtConfig({
  compatibilityDate: '2026-01-01',
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  // Dossier de build séparé pour lancer une instance de test à côté du serveur de développement.
  ...(process.env.OPERIA_BUILD_DIR ? { buildDir: process.env.OPERIA_BUILD_DIR } : {}),
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      title: 'Operia',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  // useI18n disponible partout sans import explicite.
  imports: {
    presets: [{ from: 'vue-i18n', imports: ['useI18n'] }],
  },
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: { include: ['vue-i18n', 'd3-force', 'dompurify', 'lucide-vue-next', 'marked'] },
  },
  nitro: {
    // Code partagé avec la ligne de commande, hors du dossier server : à intégrer au serveur.
    // Sans cela, le mode développement l'importe avec un chemin faux.
    externals: { inline: [/[\\/]bin[\\/]access\.mjs$/] },
    // Dossier de sortie séparé pour construire une version de test sans toucher à .output.
    ...(process.env.OPERIA_OUTPUT_DIR ? { output: { dir: process.env.OPERIA_OUTPUT_DIR } } : {}),
    // Le catalogue (agents, skills, templates…) et les migrations SQL sont embarqués
    // dans le serveur : ils voyagent avec le paquet npm.
    serverAssets: [
      { baseName: 'catalog', dir: './catalog' },
      { baseName: 'migrations', dir: './prisma/migrations' },
      { baseName: 'migrations-postgresql', dir: './prisma/migrations-postgresql' },
      { baseName: 'migrations-mysql', dir: './prisma/migrations-mysql' },
    ],
  },
  typescript: {
    strict: true,
  },
})
