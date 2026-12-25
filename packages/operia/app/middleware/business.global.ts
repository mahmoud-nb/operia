// Charge l'état de l'application et oriente vers le parcours d'initialisation
// tant qu'aucun business n'existe.
export default defineNuxtRouteMiddleware(async (to) => {
  const { state, locked, invitation, refresh, openSession } = useApp()
  // Lien d'ouverture (#launch=…) : le code sert une fois, puis disparaît de l'adresse.
  if (to.hash.startsWith('#launch=')) {
    await openSession(to.hash.slice('#launch='.length))
    return navigateTo({ path: to.path, query: to.query }, { replace: true })
  }
  // Lien d'invitation (#invite=…) : la page de connexion demande un mot de passe.
  if (to.hash.startsWith('#invite=')) {
    invitation.value = to.hash.slice('#invite='.length)
    locked.value = true
    return navigateTo({ path: to.path, query: to.query }, { replace: true })
  }
  if (locked.value) return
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
  // Pages d'un rôle plus large, ouvertes par leur adresse.
  if (to.path === '/connectors' && !can('admin')) return navigateTo('/')
  if (to.path === '/onboarding' && !can(to.query.new ? 'admin' : 'manager')) return navigateTo('/')
  const none = !state.value?.businesses.length
  // Aucun business attribué : les réglages l'expliquent, et mènent à son compte.
  if (none && !can('admin')) return ['/settings', '/docs'].includes(to.path) ? undefined : navigateTo('/settings')
  // Réglages et documentation restent accessibles : une clé API peut s'ajouter avant tout.
  if (none && !['/onboarding', '/settings', '/docs'].includes(to.path)) return navigateTo('/onboarding')
})
