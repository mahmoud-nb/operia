// Heures creuses d'un fournisseur. Module sans dépendance : vérifié seul par les tests.

export interface OffPeak {
  /** Part du tarif affiché facturée en dehors des heures pleines (0,5 : moitié prix). */
  factor: number
  /** Heures pleines en UTC, du lundi au vendredi : [début inclus, fin exclue]. */
  peakUtc: [number, number][]
}

/**
 * Part du tarif réellement facturée à cet instant. Les jours fériés propres au
 * fournisseur ne sont pas connus : ces jours-là, le coût estimé est un peu trop haut,
 * jamais trop bas.
 */
export function priceFactor(offPeak: OffPeak | undefined, at: Date): number {
  if (!offPeak) return 1
  const day = at.getUTCDay()
  const hour = at.getUTCHours()
  const peak = day >= 1 && day <= 5 && offPeak.peakUtc.some(([from, to]) => hour >= from && hour < to)
  return peak ? 1 : offPeak.factor
}
