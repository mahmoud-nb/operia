/**
 * Rythme de la simulation : un agent qui répond en une milliseconde ne se voit pas
 * travailler. Chaque appel prend un temps court et visible ; OPERIA_SIMULATION_PACE=0 le
 * supprime (tests), 2 le double.
 */
const DELAYS: Record<string, number> = { 'agent.step': 1300, 'approval.revise': 1300, 'mission.consolidate': 1100, 'orchestrator.turn': 700, 'discovery.extract': 1200, 'onboarding.activate': 1100, 'advisor.review': 900 }

/** Business préparés en accéléré (démonstration). */
const hurried = new Set<string>()
export function hurry(businessId: string, on: boolean): void {
  if (on) hurried.add(businessId)
  else hurried.delete(businessId)
}

export function pause(purpose: string, businessId: string): Promise<void> {
  if (hurried.has(businessId)) return Promise.resolve()
  const setting = Number(process.env.OPERIA_SIMULATION_PACE || 1)
  const delay = (DELAYS[purpose] ?? 350) * (Number.isFinite(setting) ? Math.max(0, setting) : 1)
  return delay > 0 ? new Promise(resolve => setTimeout(resolve, delay)) : Promise.resolve()
}
