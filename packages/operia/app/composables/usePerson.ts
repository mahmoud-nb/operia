import { ref } from 'vue'

// La personne connectée, son rôle et les noms de l'équipe. En solo, une personne sans nom
// qui peut tout faire. L'interface cache ce qu'un rôle ne permet pas ; c'est le serveur qui
// l'interdit (voir server/core/roles.ts).

export type Role = 'viewer' | 'contributor' | 'manager' | 'admin'
export const ROLES: Role[] = ['viewer', 'contributor', 'manager', 'admin']

export interface Me {
  /** Vide en solo. */
  id: string
  name: string
  email: string
  role: Role
  owner: boolean
  /** A accès à tous les business. */
  all: boolean
  /** Compte que la licence ne couvre pas : lecture seule. */
  limited: boolean
}

const me = ref<Me>({ id: '', name: '', email: '', role: 'admin', owner: true, all: true, limited: false })
const people = ref<{ id: string, name: string, owner: boolean }[]>([])

export function usePerson() {
  return { me, people }
}

/** Appelée à chaque lecture de l'état de l'application. */
export function setPerson(person: Me, names: typeof people.value) {
  me.value = person
  people.value = names
}

export const can = (role: Role): boolean => ROLES.indexOf(me.value.role) >= ROLES.indexOf(role)

/**
 * Nom d'un auteur enregistré (« user », « user:<identifiant> », idem pour « mcp »), ou « vous ».
 * Sans identifiant, l'action date d'avant l'équipe : elle vient du propriétaire.
 */
export function authorName(author: string): string {
  const id = author.split(':')[1] ?? people.value.find(person => person.owner)?.id ?? ''
  const self = me.value.id ? id === me.value.id : !id || Boolean(people.value.find(person => person.id === id)?.owner)
  return self ? '' : people.value.find(person => person.id === id)?.name ?? '?'
}

/** Initiales pour l'avatar. */
export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => [...word][0]!.toUpperCase()).join('')
