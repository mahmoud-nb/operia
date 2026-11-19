import { createI18n } from 'vue-i18n'
import ar from './ar'
import en from './en'
import fr from './fr'

// Internationalisation de l'interface. L'anglais est la langue de référence et de
// repli : une clé absente d'une traduction s'affiche en anglais.

export type LocaleCode = 'en' | 'fr' | 'ar'

export const LOCALES: { code: LocaleCode, name: string, dir: 'ltr' | 'rtl', intl: string }[] = [
  { code: 'en', name: 'English', dir: 'ltr', intl: 'en-US' },
  { code: 'fr', name: 'Français', dir: 'ltr', intl: 'fr-FR' },
  // Chiffres latins : plus lisibles pour les montants, tokens et dates techniques.
  { code: 'ar', name: 'العربية', dir: 'rtl', intl: 'ar-u-nu-latn' },
]

export const DEFAULT_LOCALE: LocaleCode = 'en'
const STORAGE_KEY = 'operia.locale'

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: DEFAULT_LOCALE,
  fallbackLocale: DEFAULT_LOCALE,
  messages: { en, fr, ar },
  missingWarn: false,
  fallbackWarn: false,
})

export function isLocale(value: unknown): value is LocaleCode {
  return LOCALES.some(l => l.code === value)
}

export function currentLocale(): LocaleCode {
  return i18n.global.locale.value as LocaleCode
}

/** Locale Intl (dates, nombres) correspondant à la langue de l'interface. */
export function intlLocale(): string {
  return LOCALES.find(l => l.code === currentLocale())?.intl ?? 'en-US'
}

/** Applique une langue : textes, attribut lang, sens de lecture, mémorisation locale. */
export function applyLocale(code: string): void {
  const locale = isLocale(code) ? code : DEFAULT_LOCALE
  i18n.global.locale.value = locale
  if (import.meta.client) {
    const meta = LOCALES.find(l => l.code === locale)!
    document.documentElement.lang = locale
    document.documentElement.dir = meta.dir
    try {
      localStorage.setItem(STORAGE_KEY, locale)
    }
    catch { /* stockage indisponible */ }
  }
}

export function storedLocale(): LocaleCode {
  if (!import.meta.client) return DEFAULT_LOCALE
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return isLocale(value) ? value : DEFAULT_LOCALE
  }
  catch {
    return DEFAULT_LOCALE
  }
}

/** Traduction hors composant (composables, utilitaires). */
export function tr(key: string, params?: Record<string, unknown>): string {
  return i18n.global.t(key, params ?? {})
}

/** Libellé traduit s'il existe, sinon la valeur de repli fournie. */
export function trOr(key: string, fallback: string, params?: Record<string, unknown>): string {
  return i18n.global.te(key) || i18n.global.te(key, DEFAULT_LOCALE) ? i18n.global.t(key, params ?? {}) : fallback
}

/** Les identifiants contenant des points (« mission.completed ») deviennent des clés « mission_completed ». */
export const keyOf = (id: string) => id.replace(/[.:-]/g, '_')
