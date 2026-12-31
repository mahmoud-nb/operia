// Ce que la licence permet dans l'interface. Le serveur décide et refuse le reste (voir
// server/core/license.ts) ; ici, on l'explique avant que la personne n'essaie.

/** Fonctions sous licence, et première offre qui les contient. */
export const LICENSE_FEATURES = {
  'results': 'pro',
  'budget': 'pro',
  'pdf': 'pro',
  'shared-routines': 'pro',
  'team': 'agency',
  'reviews': 'agency',
  'brand': 'agency',
} as const
export type LicenseFeature = keyof typeof LICENSE_FEATURES

export interface LicenseSummary {
  /** Faux en simulation : rien n'est limité. */
  enforced: boolean
  features: LicenseFeature[]
  /** Nombres couverts ; null = sans limite. */
  businesses: number | null
  users: number | null
  used: number
  /** Business consultables, mais dont les agents ne travaillent plus. */
  uncovered: string[]
  state: 'none' | 'invalid' | 'pending' | 'valid' | 'expiring' | 'grace' | 'expired'
  expiresAt: number | null
  graceEndsAt: number | null
}

export function useLicense() {
  const { state, currentId } = useApp()
  const license = computed(() => state.value?.license ?? null)
  const licensed = (feature: LicenseFeature): boolean => license.value?.features.includes(feature) ?? true
  /** Le business affiché n'est pas couvert : ses agents sont à l'arrêt. */
  const uncovered = computed(() => license.value?.uncovered.includes(currentId.value) ?? false)
  /** Aucun business de plus n'est couvert. */
  const full = computed(() => license.value !== null && license.value.businesses !== null && license.value.used >= license.value.businesses)
  return { license, licensed, uncovered, full }
}
