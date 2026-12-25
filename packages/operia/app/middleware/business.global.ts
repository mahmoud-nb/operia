// Charge l'état de l'application et oriente vers le parcours d'initialisation
// tant qu'aucun business n'existe.
export default defineNuxtRouteMiddleware(async (to) => {
  const { state, locked, refresh, openSession } = useApp()
  // Lien d'ouverture (#launch=…) : le code sert une fois, puis disparaît de l'adresse.
  if (to.hash.startsWith('#launch=')) {
    await openSession(to.hash.slice('#launch='.length))
    return navigateTo({ path: to.path, query: to.query }, { replace: true })
  }
  if (!state.value) {
    try {
      await refresh()
    }
    catch {
      // Le navigateur est reconnu pour « localhost » : même page, même serveur, autre adresse.
      if (locked.value && window.location.hostname === '127.0.0.1') window.location.hostname = 'localhost'
      return
    }
  }
  const none = !state.value?.businesses.length
  // Réglages et documentation restent accessibles : une clé API peut s'ajouter avant tout.
  if (none && !['/onboarding', '/settings', '/docs'].includes(to.path)) return navigateTo('/onboarding')
})
