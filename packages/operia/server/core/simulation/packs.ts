import { ar } from './ar'
import { en } from './en'
import { fr } from './fr'
import type { Pack } from './types'

const PACKS: Record<string, Pack> = { en, fr, ar }

/** Textes de la langue de travail du business (anglais par défaut, comme le reste de l'application). */
export const packOf = (language: string): Pack => PACKS[language] ?? en
