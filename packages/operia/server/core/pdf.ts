import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Conversion d'une page HTML en PDF par le navigateur déjà installé sur la machine
// (Edge ou Chrome), sans fenêtre et avec un profil temporaire : rien à télécharger, et
// le document ne quitte pas l'ordinateur. Sans navigateur, l'interface propose
// d'imprimer la page, ce qui permet aussi de l'enregistrer en PDF.
//
// OPERIA_BROWSER : chemin d'un autre navigateur Chromium, ou « off » pour désactiver.

const TIMEOUT = 45_000

function candidates(): string[] {
  const join = (base: string | undefined, ...parts: string[]) => (base ? [path.join(base, ...parts)] : [])
  if (process.platform === 'win32') {
    const { ProgramFiles, LOCALAPPDATA } = process.env
    const x86 = process.env['ProgramFiles(x86)']
    const edge = ['Microsoft', 'Edge', 'Application', 'msedge.exe']
    const chrome = ['Google', 'Chrome', 'Application', 'chrome.exe']
    return [...join(x86, ...edge), ...join(ProgramFiles, ...edge), ...join(ProgramFiles, ...chrome), ...join(x86, ...chrome), ...join(LOCALAPPDATA, ...chrome)]
  }
  if (process.platform === 'darwin') return ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Brave Browser'].map(name => `/Applications/${name}.app/Contents/MacOS/${name}`)
  return ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge-stable', 'microsoft-edge'].map(name => `/usr/bin/${name}`)
}

/** Navigateur utilisable, ou null. */
export function pdfBrowser(): string | null {
  const custom = process.env.OPERIA_BROWSER?.trim()
  if (custom) return custom.toLowerCase() !== 'off' && existsSync(custom) ? custom : null
  return candidates().find(file => existsSync(file)) ?? null
}

export async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = pdfBrowser()
  if (!browser) throw new Error('No Chromium-based browser found.')
  const dir = await mkdtemp(path.join(os.tmpdir(), 'operia-pdf-'))
  try {
    const [page, pdf] = [path.join(dir, 'report.html'), path.join(dir, 'report.pdf')]
    await writeFile(page, html, 'utf8')
    const args = [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
      '--disable-background-networking', '--disable-component-update', `--user-data-dir=${path.join(dir, 'profile')}`,
      // Dans un conteneur lancé en root, Chromium refuse de démarrer avec son bac à sable. La page ne contient aucun script.
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      '--no-pdf-header-footer', `--print-to-pdf=${pdf}`, pathToFileURL(page).href,
    ]
    await new Promise<void>((resolve, reject) => {
      execFile(browser, args, { timeout: TIMEOUT, windowsHide: true }, (error) => {
        // Le navigateur peut signaler une erreur annexe alors que le fichier est bien écrit.
        if (error && !existsSync(pdf)) reject(error)
        else resolve()
      })
    })
    // Sous Windows, le lanceur peut rendre la main juste avant la fin de l'écriture.
    for (let i = 0; i < 40; i++) {
      const file = await readFile(pdf).catch(() => null)
      if (file?.subarray(0, 5).toString() === '%PDF-' && file.subarray(-1024).includes('%%EOF')) return file
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('The browser did not produce the PDF.')
  }
  finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => null)
  }
}
