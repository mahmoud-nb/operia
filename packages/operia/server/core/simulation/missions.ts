import type { Plan } from './types'

/** Étapes du plan confiées aux agents présents dans l'équipe ; les autres sortent du plan. */
export function buildMission(plan: Plan, agents: { slug: string }[], objective: string) {
  const steps = plan.steps.flatMap((step) => {
    const agent = step.agent.find(slug => agents.some(a => a.slug === slug))
    return agent ? [{ agent, title: step.title, task: step.task, why: step.why, expected: step.expected, ...(step.skill ? { skill: step.skill } : {}), deliverable: step.deliverable }] : []
  })
  return {
    title: plan.title,
    objective,
    rationale: plan.rationale,
    deliverables: steps.map(step => step.deliverable),
    steps: steps.map(({ deliverable: _, ...step }) => step),
  }
}
