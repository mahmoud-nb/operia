import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

// Le catalogue de l'application est la seule source : les guides, les agents et les
// compétences affichés ici sont ceux qu'Operia embarque. Rien n'est recopié.
// Dans l'application, l'anglais est à la racine du catalogue et le français dans `locales/fr`.
const CATALOG = '../packages/operia/catalog'
const list = z.string().default('').transform(value => value.split(',').map(item => item.trim()).filter(Boolean))
const agent = z.object({ name: z.string(), title: z.string(), department: z.string(), role: z.string(), description: z.string(), tier: z.string(), skills: list, criteria: z.array(z.string()).default([]) })
const skill = z.object({ name: z.string(), title: z.string(), description: z.string(), category: z.string() })

export const collections = {
  guides: defineCollection({
    loader: glob({ base: `${CATALOG}/docs`, pattern: '{fr,en}/*.md' }),
    schema: z.object({ title: z.string(), order: z.number() }),
  }),
  pages: defineCollection({
    loader: glob({ base: './src/content/docs', pattern: '{fr,en}/*.md' }),
    schema: z.object({ title: z.string() }),
  }),
  agentsFr: defineCollection({ loader: glob({ base: `${CATALOG}/locales/fr/agents`, pattern: '*.md' }), schema: agent }),
  agentsEn: defineCollection({ loader: glob({ base: `${CATALOG}/agents`, pattern: '*.md' }), schema: agent }),
  skillsFr: defineCollection({ loader: glob({ base: `${CATALOG}/locales/fr/skills`, pattern: '*.md' }), schema: skill }),
  skillsEn: defineCollection({ loader: glob({ base: `${CATALOG}/skills`, pattern: '*/SKILL.md' }), schema: skill }),
}
