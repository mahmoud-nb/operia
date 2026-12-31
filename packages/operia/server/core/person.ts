import { AsyncLocalStorage } from 'node:async_hooks'

// La personne au nom de qui un appel s'exécute. Fixée une fois par requête (voir
// roles.ts), elle suit tout le travail que cette requête déclenche : le journal note
// son nom et les messages sont dans sa langue, sans la passer de fonction en fonction.
//
// En solo il n'y a pas de compte : SOLO peut tout faire et n'a pas de nom. Hors de toute
// requête (routine planifiée, tâche de fond) il n'y a personne : c'est Operia qui agit.

/** Du plus restreint au plus large : chaque rôle peut aussi ce que peut le précédent. */
export const ROLES = ['viewer', 'contributor', 'manager', 'admin'] as const
export type Role = typeof ROLES[number]

export interface Person {
  id: string
  name: string
  role: Role
  /** Business accessibles ; null = tous. */
  businesses: string[] | null
  owner: boolean
  locale: string
  /** Compte au-delà de ce que couvre la licence : son rôle est ramené à la lecture seule. */
  limited?: boolean
}

export const SOLO: Person = { id: '', name: '', role: 'admin', businesses: null, owner: true, locale: '' }

const store = new AsyncLocalStorage<Person | null>()

export const asPerson = <T>(person: Person, fn: () => T): T => store.run(person, fn)
/** Travail commun à toute l'équipe : ni auteur, ni langue personnelle. */
export const asSystem = <T>(fn: () => T): T => store.run(null, fn)
export const currentPerson = (): Person | null => store.getStore() ?? null

export const isRole = (value: unknown): value is Role => ROLES.includes(value as Role)
export const atLeast = (person: Person, role: Role): boolean => ROLES.indexOf(person.role) >= ROLES.indexOf(role)
export const sees = (person: Person, businessId: string): boolean => person.businesses === null || person.businesses.includes(businessId)

/** Droits de la personne en cours ; une tâche de fond n'est pas limitée. */
export const can = (role: Role): boolean => {
  const person = currentPerson()
  return !person || atLeast(person, role)
}
export const canSee = (businessId: string): boolean => {
  const person = currentPerson()
  return !person || sees(person, businessId)
}
export const seesAll = (): boolean => (currentPerson()?.businesses ?? null) === null

/** Auteur à enregistrer : « user » en solo, « user:<identifiant> » en équipe (idem pour « mcp »). */
export function authorOf(actor: string): string {
  const id = currentPerson()?.id
  return id && (actor === 'user' || actor === 'mcp') ? `${actor}:${id}` : actor
}
