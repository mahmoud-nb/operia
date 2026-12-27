// Prépare un logo choisi par l'utilisateur : une image trop grande est réduite ici, pour que
// le document reste léger sans lui demander de retoucher son fichier. Un SVG est gardé tel quel.

/** Limite du serveur (voir server/core/report-brand.ts). */
const MAX_BYTES = 400_000
const MAX_WIDTH = 1040
const MAX_HEIGHT = 400

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})
const weight = (url: string) => (url.length - url.indexOf(',')) * 3 / 4

/** Image prête à enregistrer, ou null si ce fichier n'en est pas une. */
export async function readLogo(file: File): Promise<string | null> {
  if (file.type === 'image/svg+xml') return dataUrl(file)
  const image = await createImageBitmap(file).catch(() => null)
  if (!image) return null
  const scale = Math.min(1, MAX_WIDTH / image.width, MAX_HEIGHT / image.height)
  if (scale === 1 && file.size <= MAX_BYTES / 2 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return dataUrl(file)
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) })
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const png = canvas.toDataURL('image/png')
  return weight(png) <= MAX_BYTES ? png : canvas.toDataURL('image/webp', 0.9)
}
