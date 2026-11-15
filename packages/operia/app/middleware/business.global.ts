// Charge l'état de l'application et oriente vers le parcours d'initialisation
// tant qu'aucun business n'existe.
export default defineNuxtRouteMiddleware(async (to) => {
  const { state, refresh } = useApp()
  if (!state.value) {
    try {
      await refresh()
    }
    catch {
      return
    }
  }
  const none = !state.value?.businesses.length
  if (none && to.path !== '/onboarding') return navigateTo('/onboarding')
})
