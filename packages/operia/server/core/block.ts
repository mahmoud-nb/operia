import { budgetBlock } from './budget'
import { licenseBlock } from './license'

/**
 * Raison pour laquelle les agents ne peuvent pas travailler pour un business : licence qui ne le
 * couvre pas, ou budget du mois atteint. Chaîne vide s'ils le peuvent. Vérifiée avant chaque
 * exécution d'agent (voir runtime.ts) et avant tout ce qui en prépare une.
 */
export const agentsBlock = async (businessId: string): Promise<string> => await licenseBlock(businessId) || await budgetBlock(businessId)
