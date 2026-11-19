import { LOCALES, applyLocale, i18n, storedLocale } from '~/i18n'

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(i18n)
  // Langue mémorisée dans le navigateur, en attendant la préférence du serveur.
  applyLocale(storedLocale())
  // lang et dir passent par le gestionnaire d'en-tête : sinon il rétablirait ses
  // propres valeurs sur <html> après le montage.
  const locale = i18n.global.locale
  useHead({
    htmlAttrs: {
      lang: () => locale.value,
      dir: () => LOCALES.find(l => l.code === locale.value)?.dir ?? 'ltr',
    },
  })
})
