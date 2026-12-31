import { getSetting, setSetting } from './db'
import { fail } from './i18n'
import { hasFeature, requireFeature } from './license'

// Marque affichée sur les rapports remis aux clients : logo, nom, couleur et coordonnées de
// l'agence. Une seule pour tout l'espace de travail, donc réservée aux administrateurs. Elle
// est appliquée à l'affichage : en changer met aussi à jour les rapports déjà créés, sans
// toucher à leurs chiffres ni à leurs textes.

export interface ReportBrand {
  name: string
  /** « #rrggbb » ; vide = couleur d'origine. */
  color: string
  /** Une ligne en bas du document : site, email, téléphone. */
  contact: string
  /** Image en « data: », pour que le document reste autonome ; vide = pas de logo. */
  logo: string
}

const KEY = 'report.brand'
const EMPTY: ReportBrand = { name: '', color: '', contact: '', logo: '' }
export const MAX_LOGO = 400_000

const line = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Contenu réel du fichier, quel que soit le type annoncé. Un SVG affiché comme image n'exécute aucun script. */
function kindOf(file: Buffer): string | null {
  if (file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'png'
  if (file.subarray(0, 3).equals(Buffer.from([0xFF, 0xD8, 0xFF]))) return 'jpeg'
  if (file.subarray(0, 4).toString('latin1') === 'RIFF' && file.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  return /^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>[]*(\[[^\]]*\])?[^>]*>\s*)*<svg[\s>]/i.test(file.subarray(0, 20_000).toString('utf8')) ? 'svg+xml' : null
}

function cleanLogo(value: unknown): string {
  const text = String(value ?? '')
  if (!text) return ''
  const encoded = text.match(/^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/]+={0,2})$/)?.[1]
  if (!encoded) return fail('reports.logoInvalid')
  if (encoded.length > MAX_LOGO * 4 / 3 + 4) fail('reports.logoTooBig', { max: MAX_LOGO / 1000 })
  const file = Buffer.from(encoded, 'base64')
  const kind = kindOf(file) ?? fail('reports.logoInvalid')
  return `data:image/${kind};base64,${file.toString('base64')}`
}

export function cleanBrand(input: Record<string, unknown>): ReportBrand {
  const color = String(input.color ?? '').trim().toLowerCase()
  if (color && !/^#[0-9a-f]{6}$/.test(color)) fail('reports.colorInvalid')
  return { name: line(input.name, 80), color, contact: line(input.contact, 160), logo: cleanLogo(input.logo) }
}

/** Marque enregistrée, telle qu'on la modifie. */
export const savedBrand = async (): Promise<ReportBrand> => ({ ...EMPTY, ...await getSetting<Partial<ReportBrand>>(KEY, {}) })

/** Marque appliquée aux rapports : sans licence, celle qui est enregistrée est gardée mais ne s'affiche plus. */
export const reportBrand = async (): Promise<ReportBrand> => (await hasFeature('brand') ? savedBrand() : EMPTY)

export async function saveReportBrand(input: Record<string, unknown>): Promise<ReportBrand> {
  const brand = cleanBrand(input)
  // Tout effacer reste possible.
  if (Object.values(brand).some(Boolean)) await requireFeature('brand')
  await setSetting(KEY, brand)
  return brand
}

// ───────────── Couleurs du document ─────────────

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(value => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Même teinte, assombrie jusqu'à rester lisible en petit texte sur fond blanc (contraste de 4,5). */
export function readable(color: string): string {
  let rgb = [1, 3, 5].map(at => Number.parseInt(color.slice(at, at + 2), 16))
  while (1.05 / (luminance(rgb) + 0.05) < 4.5) rgb = rgb.map(value => Math.floor(value * 0.94))
  return `#${rgb.map(value => value.toString(16).padStart(2, '0')).join('')}`
}
