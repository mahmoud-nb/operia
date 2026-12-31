import { createError, createRouter, defineEventHandler, useBase } from 'h3'
import { registerAgents } from '../core/api/agents'
import { registerAssist } from '../core/api/assist'
import { registerBusiness } from '../core/api/business'
import { registerDatabase } from '../core/api/database'
import { registerGovernance } from '../core/api/governance'
import { registerLicense } from '../core/api/license'
import { registerMemory } from '../core/api/memory'
import { registerReports } from '../core/api/reports'
import { registerReviews } from '../core/api/reviews'
import { registerRoutines } from '../core/api/routines'
import { registerSettings } from '../core/api/settings'
import { registerSimulationApi } from '../core/api/simulation'
import { registerTeam } from '../core/api/team'
import { registerUpdates } from '../core/api/updates'
import { registerWork } from '../core/api/work'
import { protect } from '../core/roles'

// Toute l'API REST, regroupée par domaine dans server/core/api. Les droits de chaque route
// sont dans server/core/roles.ts.
const base = createRouter()
const { router, check } = protect(base)
registerBusiness(router)
registerMemory(router)
registerAgents(router)
registerWork(router)
registerReports(router)
registerRoutines(router)
registerGovernance(router)
registerReviews(router)
registerAssist(router)
registerSimulationApi(router)
registerSettings(router)
registerDatabase(router)
registerUpdates(router)
registerTeam(router)
registerLicense(router)
check()
base.use('/**', defineEventHandler(() => {
  throw createError({ statusCode: 404, statusMessage: 'Not Found', message: "Route d'API inconnue." })
}))

export default useBase('/api', base.handler)
