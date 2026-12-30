import { defineConfig } from 'astro/config'

// SITE_URL (ex. https://exemple.fr) active les adresses canoniques et l'aperçu de partage.
// Sans elle, le site se construit normalement : utile tant que le domaine n'est pas choisi.
// SITE_BASE (ex. /operia) : dossier où le site est servi, quand il n'est pas à la racine du domaine.
export default defineConfig({
  site: process.env.SITE_URL || undefined,
  base: process.env.SITE_BASE || '/',
  compressHTML: true,
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark-default' },
      defaultColor: false,
    },
  },
})
