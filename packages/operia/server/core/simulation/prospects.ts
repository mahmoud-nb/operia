import { packOf } from './packs'
import { between, pickFrom, random } from './text'
import type { DraftProspect, Profile } from './types'

// Prospects fictifs : tirés des segments visés, stables d'un essai à l'autre, jamais
// déjà présents dans le pipeline. Ils portent toujours la marque « simulé ».

export function draftProspects(profile: Profile, count: number, seed = ''): DraftProspect[] {
  const pack = packOf(profile.language)
  const rnd = random(`${profile.id}:${seed}:${profile.prospects.length}`)
  const taken = new Set(profile.prospects.map(p => p.name.toLowerCase()))
  const list: DraftProspect[] = []
  for (let attempt = 0; list.length < count && attempt < count * 12; attempt++) {
    const segment = profile.segments[list.length % profile.segments.length]!
    const forms = pack.orgs.find(org => org.match.test(segment))?.forms ?? pack.defaultOrgs
    // Un nom propre différent à chaque fois, tant qu'il en reste.
    const free = pack.names.filter(root => ![...taken].some(used => used.includes(root.toLowerCase())))
    const name = pickFrom(rnd, forms).replace('{n}', pickFrom(rnd, free.length ? free : pack.names))
    if (taken.has(name.toLowerCase())) continue
    taken.add(name.toLowerCase())
    list.push(describe(profile, name, segment, `${seed}:${name}`))
  }
  return list.sort((a, b) => b.score - a.score)
}

/** Fiche fictive d'une organisation donnée (nom fourni par l'utilisateur ou tiré au sort). */
export function describe(profile: Profile, name: string, segment = profile.segments[0]!, seed = name): DraftProspect {
  const pack = packOf(profile.language)
  const rnd = random(`${profile.id}:${seed}`)
  return {
    name,
    segment,
    score: between(rnd, 58, 94),
    need: pickFrom(rnd, pack.sectors[profile.sector].pains),
    size: pickFrom(rnd, pack.sizes),
    contact: pickFrom(rnd, pack.contacts),
    place: profile.place,
  }
}

/** Prospect déjà enregistré, remis en forme pour les livrables. */
export function fromProspect(profile: Profile, prospect: Profile['prospects'][number]): DraftProspect {
  const base = describe(profile, prospect.name, String(prospect.data.segment ?? profile.segments[0]))
  return {
    ...base,
    score: prospect.score ?? base.score,
    need: String(prospect.data.need ?? base.need),
    size: String(prospect.data.size ?? base.size),
    contact: String(prospect.data.contact ?? base.contact),
  }
}
