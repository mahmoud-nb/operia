import type { ImageMetadata } from 'astro'
import type { Lang } from '~/i18n'

const files = import.meta.glob<{ default: ImageMetadata }>('/src/assets/captures/*/*.webp', { eager: true })

/** Capture de l'application dans la langue du site : `src/assets/captures/<langue>/<nom>.webp`. */
export function capture(lang: Lang, name: string) {
  const file = files[`/src/assets/captures/${lang}/${name}.webp`]
  if (!file) throw new Error(`Capture absente : ${lang}/${name}.webp`)
  return file.default
}
