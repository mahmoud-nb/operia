// Langues du site. Le français est à la racine, l'anglais sous /en/.
// Les textes restent à côté de ce qu'ils décrivent : chaque composant appelle `pick`,
// et la version anglaise doit avoir exactement la même forme que la française.

export const LANGS = ['fr', 'en'] as const
export type Lang = (typeof LANGS)[number]
export type Text = Record<Lang, string>

export const LANG_NAMES: Text = { fr: 'Français', en: 'English' }
export const LOCALES: Text = { fr: 'fr_FR', en: 'en_GB' }

/** Le site peut être servi dans un sous-dossier (GitHub Pages) : toute adresse interne passe par `at`. */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')
export const at = (path: string) => BASE + path

export const langOf = (url: URL): Lang => /^\/en(\/|$)/.test(url.pathname.slice(BASE.length)) ? 'en' : 'fr'
export const pick = <T>(lang: Lang, texts: { fr: T, en: NoInfer<T> }): T => texts[lang]

/** Une même page dans les deux langues : sert au sélecteur et aux balises `hreflang`. */
export const routes = {
  home: { fr: at('/'), en: at('/en/') },
  pricing: { fr: at('/tarifs/'), en: at('/en/pricing/') },
  docs: { fr: at('/docs/'), en: at('/en/docs/') },
} satisfies Record<string, Text>

/** Chemins d'une page `[...lang]` : `undefined` pour la racine. */
export const langPaths = () => LANGS.map(lang => ({ params: { lang: lang === 'fr' ? undefined : lang }, props: { lang } }))

/** Apostrophes et guillemets : le catalogue de l'application écrit les siens droits. */
export const tidy = (text: string, lang: Lang) => {
  const curly = text.replace(/'/g, '’')
  return lang === 'en' ? curly.replace(/"([^"]*)"/g, '“$1”') : curly
}
