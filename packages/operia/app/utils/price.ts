// Prix d'une offre, d'un produit ou d'un service : un texte libre (« 95 € par semaine »)
// rangé dans les données de l'élément, que l'interface montre dans une simple case.

/** Clés sous lesquelles un agent, une source ou l'utilisateur a pu ranger le prix ; la première fait foi. */
const PRICE_KEYS = ['pricing', 'price', 'prix', 'tarif'] as const
const PRICED_TYPES = ['product', 'service', 'offer']

type Data = Record<string, any>

const filled = (value: unknown) => value != null && value !== ''
const keyOf = (data: Data) => PRICE_KEYS.find(key => filled(data[key]))

/** Prix lisible. Un agent peut ranger plusieurs montants : « mensuel : 29 € · annuel : 290 € ». */
export function priceText(data?: Data | null): string {
  const key = keyOf(data ?? {})
  if (!key) return ''
  const value = data![key]
  if (typeof value !== 'object') return String(value)
  return Object.entries(value).filter(([, amount]) => filled(amount))
    .map(([label, amount]) => `${Array.isArray(value) ? '' : `${label} : `}${typeof amount === 'object' ? JSON.stringify(amount) : amount}`).join(' · ')
}

/** La case s'affiche pour ce qui se vend, et partout où un prix est déjà connu (un concurrent, par exemple). */
export const hasPriceField = (type: string, data?: Data | null) => PRICED_TYPES.includes(type) || Boolean(keyOf(data ?? {}))

/** Le reste des données, sans le prix. */
export const withoutPrice = (data?: Data | null): Data => Object.fromEntries(Object.entries(data ?? {}).filter(([key]) => !(PRICE_KEYS as readonly string[]).includes(key)))

/** Données à enregistrer : prix inchangé, il garde sa forme ; modifié, il n'en reste qu'un ; vidé, il disparaît. */
export function withPrice(rest: Data, original: Data | null | undefined, text: string): Data {
  const price = text.trim()
  if (price === priceText(original)) return { ...Object.fromEntries(Object.entries(original ?? {}).filter(([key]) => (PRICE_KEYS as readonly string[]).includes(key))), ...rest }
  return price ? { pricing: price, ...rest } : rest
}
