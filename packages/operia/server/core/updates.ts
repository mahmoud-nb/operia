import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { catalog } from './catalog'
import { db, getSetting, setSetting } from './db'
import { fail } from './i18n'
import { BRAND } from './paths'

// Mises à jour d'Operia : vérification de la dernière version publiée sur npm,
// installation en un clic quand Operia tourne dans un workspace (npx create-operia),
// redémarrage par la ligne de commande, nouveautés après une mise à jour.
//
// La ligne de commande (bin/operia.mjs) indique au serveur comment il a été installé :
//   OPERIA_INSTALL          workspace | global | npx | source
//   OPERIA_INSTALL_DIR      dossier du workspace (installation « workspace »)
//   OPERIA_PACKAGE_MANAGER  npm | pnpm | yarn | bun
//   OPERIA_SUPERVISED=1     le serveur peut demander à être redémarré (code de sortie 75)
// Autres réglages : OPERIA_UPDATE_CHECK=0 (aucune vérification automatique),
// OPERIA_REGISTRY_URL (registre npm, pour les tests ou un registre interne).

const PACKAGE = BRAND.slug
const DAY = 24 * 3600_000
export const RESTART_CODE = 75

export type InstallMode = 'workspace' | 'global' | 'npx' | 'source' | 'unknown'
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'
const MODES: InstallMode[] = ['workspace', 'global', 'npx', 'source']
const MANAGERS: PackageManager[] = ['npm', 'pnpm', 'yarn', 'bun']
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?$/i

// ───────────── Versions ─────────────

function parseVersion(value: string) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9a-z.-]+))?/i.exec(value.trim())
  if (!match) return null
  return { parts: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ?? '' }
}

/** Comparaison SemVer : négatif si a < b, positif si a > b. Une préversion précède la version finale. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x.parts[i] !== y.parts[i]) return x.parts[i]! - y.parts[i]!
  if (x.pre === y.pre) return 0
  if (!x.pre) return 1
  if (!y.pre) return -1
  const p = x.pre.split('.')
  const q = y.pre.split('.')
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1
    if (q[i] === undefined) return 1
    const [m, n] = [Number(p[i]), Number(q[i])]
    const diff = Number.isInteger(m) && Number.isInteger(n) ? m - n : p[i]!.localeCompare(q[i]!)
    if (diff) return diff
  }
  return 0
}

/**
 * La version de Node satisfait-elle la plage demandée (« >=22.16 », « >=22.16.0 <25 », « ^22.16.0 ») ?
 * null quand la plage n'est pas comprise : on ne bloque rien sur une supposition.
 */
export function nodeSatisfies(range: string, current = process.versions.node): boolean | null {
  if (!range.trim() || range.includes('||')) return null
  let ok = true
  for (const comparator of range.trim().split(/\s+/)) {
    const match = /^(>=|>|<=|<|\^|=)?v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(comparator)
    if (!match) return null
    const target = `${match[2]}.${match[3] ?? 0}.${match[4] ?? 0}`
    const diff = compareVersions(current, target)
    switch (match[1] ?? '=') {
      case '>=': ok &&= diff >= 0; break
      case '>': ok &&= diff > 0; break
      case '<=': ok &&= diff <= 0; break
      case '<': ok &&= diff < 0; break
      case '^': ok &&= diff >= 0 && Number(current.split('.')[0]) === Number(match[2]); break
      default: ok &&= diff === 0
    }
  }
  return ok
}

// ───────────── Installation en cours ─────────────

export function installInfo() {
  const env = process.env.OPERIA_INSTALL as InstallMode | undefined
  const mode: InstallMode = env && MODES.includes(env) ? env : import.meta.dev ? 'source' : 'unknown'
  const dir = process.env.OPERIA_INSTALL_DIR ?? ''
  const manager = MANAGERS.includes(process.env.OPERIA_PACKAGE_MANAGER as PackageManager) ? process.env.OPERIA_PACKAGE_MANAGER as PackageManager : 'npm'
  const supervised = process.env.OPERIA_SUPERVISED === '1'
  return { mode, dir, manager, supervised, canInstall: mode === 'workspace' && Boolean(dir) && fs.existsSync(path.join(dir, 'package.json')) }
}

/** Commande à lancer soi-même pour installer une version, selon la façon dont Operia est installé. */
export function updateCommand(version: string, info = installInfo()): string {
  const spec = `${PACKAGE}@${version}`
  switch (info.mode) {
    case 'workspace': return { npm: `npm install ${spec}`, pnpm: `pnpm add ${spec}`, yarn: `yarn add ${spec}`, bun: `bun add ${spec}` }[info.manager]
    case 'global': return `npm install -g ${spec}`
    case 'npx': return `npx ${spec} start`
    case 'source': return 'git pull && pnpm install && pnpm build'
    default: return `npm install ${spec}`
  }
}

// ───────────── Vérification ─────────────

interface RegistryState {
  latest: string
  /** Plage de Node demandée par la dernière version (engines.node). */
  node: string
  /** Message npm si la version installée est dépréciée (faille, bogue grave…). */
  deprecated: string
  unpublished: boolean
  checkedAt: string
  error: string
}

const registry = () => (process.env.OPERIA_REGISTRY_URL || 'https://registry.npmjs.org').replace(/\/+$/, '')

export const autoCheckLocked = () => process.env.OPERIA_UPDATE_CHECK === '0'

export async function autoCheck(): Promise<boolean> {
  return !autoCheckLocked() && await getSetting('updates.auto', true)
}

/** Interroge le registre npm (métadonnées abrégées, sans donnée sur le workspace). */
export async function checkForUpdates(): Promise<RegistryState> {
  const previous = await getSetting<RegistryState | null>('updates.state', null)
  let state: RegistryState
  try {
    const response = await fetch(`${registry()}/${PACKAGE}`, {
      headers: { accept: 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8' },
      signal: AbortSignal.timeout(8000),
    })
    if (response.status === 404) {
      state = { latest: '', node: '', deprecated: '', unpublished: true, checkedAt: new Date().toISOString(), error: '' }
    }
    else {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json() as { 'dist-tags'?: Record<string, string>, versions?: Record<string, { engines?: { node?: string }, deprecated?: string }> }
      const latest = data['dist-tags']?.latest ?? ''
      state = {
        latest,
        node: data.versions?.[latest]?.engines?.node ?? '',
        deprecated: data.versions?.[BRAND.version]?.deprecated ?? '',
        unpublished: false,
        checkedAt: new Date().toISOString(),
        error: '',
      }
    }
  }
  catch (error) {
    // Hors ligne ou registre indisponible : on garde la dernière réponse connue.
    // « offline » : pas de réseau, registre injoignable ou trop lent ; sinon le message reçu.
    const message = (error as Error).message
    const offline = (error as Error).name === 'TimeoutError' || /fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|network/i.test(`${message} ${(error as any)?.cause?.code ?? ''}`)
    state = { ...(previous ?? { latest: '', node: '', deprecated: '', unpublished: false }), checkedAt: new Date().toISOString(), error: offline ? 'offline' : message }
  }
  await setSetting('updates.state', state)
  if (state.latest && state.latest !== previous?.latest && compareVersions(state.latest, BRAND.version) > 0) {
    console.log(`[${BRAND.slug}] nouvelle version disponible : ${state.latest} (installée : ${BRAND.version})`)
  }
  return state
}

let started = false

/** Vérification automatique : peu après le démarrage, puis une fois par jour. */
export function startUpdateChecks(): void {
  if (started || import.meta.dev) return
  started = true
  const tick = async () => {
    if (!(await autoCheck())) return
    const state = await getSetting<RegistryState | null>('updates.state', null)
    if (state && Date.now() - new Date(state.checkedAt).getTime() < DAY) return
    await checkForUpdates()
  }
  const run = () => tick().catch(error => console.error('[updates]', error?.message ?? error))
  setTimeout(run, 15_000).unref()
  setInterval(run, 6 * 3600_000).unref()
}

// ───────────── Version installée et sauvegarde ─────────────

/** Au démarrage : retient la version, et la précédente si Operia vient d'être mis à jour. */
export async function recordVersion(backup: string): Promise<void> {
  const previous = await getSetting('app.version', '')
  if (previous && previous !== BRAND.version) {
    await setSetting('updates.updatedFrom', { from: previous, to: BRAND.version, at: new Date().toISOString(), backup })
    console.log(`[${BRAND.slug}] mise à jour : ${previous} → ${BRAND.version}`)
  }
  if (previous !== BRAND.version) await setSetting('app.version', BRAND.version)
  if (backup) await setSetting('updates.backup', { file: backup, at: new Date().toISOString(), version: previous || BRAND.version })
}

// ───────────── Installation et redémarrage ─────────────

export interface UpdateJob {
  state: 'idle' | 'running' | 'done' | 'failed'
  version: string
  log: string
  installed?: string
  startedAt?: string
  finishedAt?: string
}

let job: UpdateJob = { state: 'idle', version: '', log: '' }

export const updateJob = (): UpdateJob => job

function installedVersion(dir: string): string {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', PACKAGE, 'package.json'), 'utf8')).version ?? ''
  }
  catch {
    return ''
  }
}

/** Installe une version dans le workspace (la dernière, ou la précédente pour revenir en arrière). */
export async function installVersion(version: string): Promise<UpdateJob> {
  const info = installInfo()
  if (!info.canInstall) fail('updates.manualOnly')
  if (job.state === 'running') fail('updates.busy')
  if (!VERSION.test(version)) fail('updates.invalidVersion')
  const state = await getSetting<RegistryState | null>('updates.state', null)
  const from = await getSetting<{ from: string } | null>('updates.updatedFrom', null)
  if (version !== state?.latest && version !== from?.from) fail('updates.unknownVersion', { version })
  if (version === BRAND.version) fail('updates.alreadyInstalled', { version })

  const spec = `${PACKAGE}@${version}`
  const custom = process.env.OPERIA_REGISTRY_URL ? [`--registry=${registry()}`] : []
  const args = {
    npm: ['install', spec, '--save', '--no-audit', '--no-fund', ...custom],
    pnpm: ['add', spec, ...custom],
    yarn: ['add', spec, ...custom],
    bun: ['add', spec, ...custom],
  }[info.manager]

  job = { state: 'running', version, log: `$ ${info.manager} ${args.join(' ')}\n`, startedAt: new Date().toISOString() }
  // Windows : npm, pnpm… sont des scripts .cmd, lancés par le shell (arguments vérifiés plus haut).
  const child = process.platform === 'win32'
    ? spawn([info.manager, ...args].join(' '), { cwd: info.dir, shell: true, env: process.env, windowsHide: true })
    : spawn(info.manager, args, { cwd: info.dir, env: process.env })
  const append = (chunk: Buffer) => {
    job.log = (job.log + chunk.toString()).slice(-6000)
  }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  child.on('error', (error) => {
    job = { ...job, state: 'failed', log: `${job.log}\n${error.message}`, finishedAt: new Date().toISOString() }
  })
  child.on('close', (code) => {
    if (job.state !== 'running') return
    const installed = installedVersion(info.dir)
    const ok = code === 0 && installed === version
    job = { ...job, state: ok ? 'done' : 'failed', installed, finishedAt: new Date().toISOString() }
    if (!ok && code === 0) job.log += `\nVersion installée : ${installed || '?'}`
    console.log(`[${BRAND.slug}] installation de ${spec} : ${ok ? 'terminée — redémarrage nécessaire' : 'échec'}`)
  })
  return job
}

/** Redémarrage demandé à la ligne de commande, qui relance le serveur (nouvelle version comprise). */
export async function restartServer(): Promise<void> {
  if (!installInfo().supervised) fail('updates.notSupervised')
  const running = await db().run.count({ where: { status: 'running' } })
  if (running) fail('updates.runsInProgress', { count: running })
  console.log(`[${BRAND.slug}] redémarrage demandé depuis l'interface`)
  setTimeout(() => process.exit(RESTART_CODE), 300).unref()
}

// ───────────── Nouveautés ─────────────

/** Section « ## <version> » du guide des nouveautés, dans la langue demandée. */
export async function releaseNotes(version: string, locale: string): Promise<{ guide: string, notes: string }> {
  const { docs } = await catalog(locale)
  const guide = docs.find(d => /whats-new|nouveautes/.test(d.slug))
  if (!guide) return { guide: '', notes: '' }
  const lines = guide.content.split('\n')
  const start = lines.findIndex(line => line.startsWith('## ') && line.slice(3).trim().split(/\s/)[0] === version)
  if (start < 0) return { guide: guide.slug, notes: '' }
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return { guide: guide.slug, notes: lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim() }
}

export async function updateStatus(locale: string) {
  const state = await getSetting<RegistryState | null>('updates.state', null)
  const info = installInfo()
  const latest = state?.latest ?? ''
  const available = Boolean(latest) && compareVersions(latest, BRAND.version) > 0
  const updatedFrom = await getSetting<{ from: string, to: string, at: string, backup: string } | null>('updates.updatedFrom', null)
  return {
    current: BRAND.version,
    latest,
    available,
    checkedAt: state?.checkedAt ?? '',
    error: state?.error ?? '',
    unpublished: state?.unpublished ?? false,
    deprecated: state?.deprecated ?? '',
    node: { current: process.versions.node, required: state?.node ?? '', ok: state?.node ? nodeSatisfies(state.node) : null },
    auto: await autoCheck(),
    autoLocked: autoCheckLocked(),
    install: { mode: info.mode, manager: info.manager, dir: info.dir, supervised: info.supervised, canInstall: info.canInstall },
    command: available ? updateCommand(latest, info) : '',
    rollbackCommand: updatedFrom?.to === BRAND.version ? updateCommand(updatedFrom.from, info) : '',
    job,
    updatedFrom: updatedFrom?.to === BRAND.version ? { ...updatedFrom, ...(await releaseNotes(BRAND.version, locale)) } : null,
    backup: await getSetting<{ file: string, at: string, version: string } | null>('updates.backup', null),
  }
}

/** Résumé pour la barre latérale : nouvelle version disponible, mise à jour récente non vue. */
export async function updateBadge() {
  const state = await getSetting<RegistryState | null>('updates.state', null)
  const updated = await getSetting<{ from: string, to: string, seen?: boolean } | null>('updates.updatedFrom', null)
  const latest = state?.latest ?? ''
  return {
    latest: latest && compareVersions(latest, BRAND.version) > 0 ? latest : '',
    updated: updated && updated.to === BRAND.version && !updated.seen ? { from: updated.from, to: updated.to } : null,
  }
}
