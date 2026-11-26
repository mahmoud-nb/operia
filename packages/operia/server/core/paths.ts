import fs from 'node:fs'
import path from 'node:path'
// Numéro de version : celui du paquet publié, seule source (voir package.json).
import { version } from '../../package.json'

// Identité du produit : un seul endroit à modifier pour renommer l'outil.
export const BRAND = {
  name: 'Operia',
  slug: 'operia',
  version,
  tagline: 'The operating system for your business',
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Racine du workspace : base SQLite, mémoire métier (Markdown), livrables, secrets. */
export function homeDir(): string {
  return ensureDir(process.env.OPERIA_HOME || path.resolve(process.cwd(), '.operia'))
}

export const dataDir = () => ensureDir(path.join(homeDir(), 'data'))
export const dbFile = () => path.join(dataDir(), 'operia.db')
export const businessDir = (code: string) => ensureDir(path.join(homeDir(), 'businesses', code))
export const memoryDir = (code: string) => ensureDir(path.join(businessDir(code), 'memory'))
export const outputsDir = (code: string) => ensureDir(path.join(businessDir(code), 'outputs'))
