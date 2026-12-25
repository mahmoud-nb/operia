import ar from './ar'
import en from './en'
import fr from './fr'
import { currentPerson } from '../person'

// Internationalisation côté serveur.
//  - t()  : messages destinés à l'utilisateur (erreurs, conseils, notifications),
//           dans la langue de l'interface choisie dans les réglages.
//  - tl() : contenu métier dans une langue donnée — en pratique la langue de
//           travail d'un business (simulation, données installées).
// Les prompts envoyés aux modèles restent en anglais : la langue des livrables est
// imposée par une consigne explicite (voir runtime.ts).

export type Locale = 'en' | 'fr' | 'ar'
export const LOCALES: Locale[] = ['en', 'fr', 'ar']
export const DEFAULT_LOCALE: Locale = 'en'

type Dictionary = typeof en
const dictionaries: Record<Locale, Dictionary> = { en, fr, ar }

/** Nom anglais des langues de travail, utilisé dans les prompts. */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  fr: 'French',
  ar: 'Arabic',
  es: 'Spanish',
  de: 'German',
}

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale)
}

/** Langue de contenu disponible la plus proche (es, de… → anglais). */
export function contentLocale(language: string | null | undefined): Locale {
  return isLocale(language) ? language : DEFAULT_LOCALE
}

let current: Locale = DEFAULT_LOCALE

/** Langue de la personne qui appelle ; sinon celle du workspace (solo, tâches de fond). */
export function uiLocale(): Locale {
  const own = currentPerson()?.locale
  return isLocale(own) ? own : current
}

/** Chiffres et dates : l'arabe garde les chiffres latins, comme dans l'interface. */
export const intlOf = (locale: string): string => (contentLocale(locale) === 'ar' ? 'ar-u-nu-latn' : contentLocale(locale) === 'fr' ? 'fr-FR' : 'en-US')
export const moneyLocale = (): string => intlOf(uiLocale())

export function setUiLocaleCache(locale: string): void {
  current = contentLocale(locale)
}

function lookup(dictionary: unknown, key: string): string | undefined {
  let node: any = dictionary
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined
    node = node[part]
  }
  return typeof node === 'string' ? node : undefined
}

function interpolate(template: string, params?: Record<string, unknown>): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name] ?? '') : match))
}

/** Traduction dans une langue donnée, avec repli sur l'anglais puis sur la clé. */
export function tl(locale: string, key: string, params?: Record<string, unknown>): string {
  const value = lookup(dictionaries[contentLocale(locale)], key) ?? lookup(dictionaries[DEFAULT_LOCALE], key) ?? key
  return interpolate(value, params)
}

/** Traduction dans la langue de l'interface. */
export function t(key: string, params?: Record<string, unknown>): string {
  return tl(uiLocale(), key, params)
}

/** Erreur dont le message est déjà traduit pour l'utilisateur. */
export function fail(key: string, params?: Record<string, unknown>): never {
  throw new Error(t(key, params))
}
