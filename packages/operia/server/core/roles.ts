import { createError, defineEventHandler, getRouterParam, type EventHandler, type H3Event, type Router } from 'h3'
import { db } from './db'
import { t } from './i18n'
import { asPerson, atLeast, sees, type Person, type Role } from './person'

// Ce que chaque rôle peut faire, route par route : la seule liste à relire pour savoir qui
// a le droit de quoi. En solo, tout est permis.
//
//   viewer       consulter ses business
//   contributor  + faire travailler les agents, préparer, corriger, enregistrer
//   manager      + valider ce qui sort, régler agents, automatisations et budget
//   admin        + clés, connecteurs, base, mises à jour, business et équipe
//
// Deuxième élément d'une règle : l'objet désigné par « :id ». Son business est vérifié, car
// ces routes n'utilisent pas toutes le business affiché. Une route sans règle empêche le
// serveur de démarrer (voir `protect`) : un oubli ne peut pas ouvrir un accès.

type Kind = keyof typeof OWNERS
type Rule = Role | [Role, Kind]

const select = { businessId: true } as const
/** Business d'un objet ; undefined s'il n'existe pas, null s'il est commun à plusieurs business. */
const OWNERS = {
  approval: (id: string) => db().approval.findUnique({ where: { id }, select }),
  conversation: (id: string) => db().conversation.findUnique({ where: { id }, select }),
  entity: (id: string) => db().entity.findUnique({ where: { id }, select }),
  hook: (id: string) => db().hook.findUnique({ where: { id }, select }),
  insight: (id: string) => db().insight.findUnique({ where: { id }, select }),
  mission: (id: string) => db().mission.findUnique({ where: { id }, select }),
  outcome: (id: string) => db().outcome.findUnique({ where: { id }, select }),
  question: (id: string) => db().question.findUnique({ where: { id }, select }),
  relation: (id: string) => db().relation.findUnique({ where: { id }, select }),
  report: (id: string) => db().report.findUnique({ where: { id }, select }),
  reviewLink: (id: string) => db().reviewLink.findUnique({ where: { id }, select }),
  routine: (id: string) => db().routine.findUnique({ where: { id }, select }),
  routineRun: (id: string) => db().routineRun.findUnique({ where: { id }, select }),
  run: (id: string) => db().run.findUnique({ where: { id }, select }),
  source: (id: string) => db().source.findUnique({ where: { id }, select }),
  task: (id: string) => db().task.findUnique({ where: { id }, select }),
}

const RULES: Record<string, Rule> = {
  // ── Consulter
  'GET /state': 'viewer',
  'GET /templates': 'viewer',
  'GET /business': 'viewer',
  'GET /dashboard': 'viewer',
  'GET /budget': 'viewer',
  'GET /budgets': 'viewer',
  'GET /scoreboard': 'viewer',
  'GET /sources': 'viewer',
  'GET /questions': 'viewer',
  'GET /memory': 'viewer',
  'GET /memory/search': 'viewer',
  'GET /memory/index': 'viewer',
  'GET /pipeline': 'viewer',
  'GET /graph': 'viewer',
  'GET /agents': 'viewer',
  'GET /agents/:slug': 'viewer',
  'GET /skills/:slug': 'viewer',
  'GET /architecture': 'viewer',
  'GET /conversations': 'viewer',
  'GET /conversations/:id': ['viewer', 'conversation'],
  'GET /missions': 'viewer',
  'GET /missions/:id': ['viewer', 'mission'],
  'GET /workflows': 'viewer',
  'GET /workflows/:id': 'viewer',
  'GET /tasks': 'viewer',
  'GET /runs/:id': ['viewer', 'run'],
  'GET /journal': 'viewer',
  'GET /activity': 'viewer',
  'GET /activity/live': 'viewer',
  'GET /reports': 'viewer',
  'GET /reports/:id': ['viewer', 'report'],
  'GET /reports/:id/view': ['viewer', 'report'],
  'GET /reports/:id/pdf': ['viewer', 'report'],
  'GET /routines': 'viewer',
  'GET /routines/:id': ['viewer', 'routine'],
  'GET /approvals': 'viewer',
  'GET /results/collect': 'viewer',
  'GET /outcomes': 'viewer',
  'GET /insights': 'viewer',
  'GET /inbox': 'viewer',
  'GET /advice/:subject/:id': 'viewer',
  'GET /guide': 'viewer',
  'GET /simulation': 'viewer',
  'GET /providers': 'viewer',
  'GET /connectors': 'viewer',
  'GET /hooks': 'viewer',
  'GET /settings': 'viewer',
  'GET /docs': 'viewer',

  // ── Son propre compte
  'PUT /settings/locale': 'viewer',
  'GET /access': 'viewer',
  'POST /access/close-others': 'viewer',
  'POST /access/mcp-token': 'viewer',
  'PATCH /me': 'viewer',
  'POST /me/password': 'viewer',
  'GET /me/two-factor': 'viewer',
  'POST /me/two-factor': 'viewer',
  'POST /me/two-factor/setup': 'viewer',
  'POST /me/two-factor/recovery': 'viewer',
  'POST /me/two-factor/disable': 'viewer',

  // ── Travailler
  'PUT /goals/:id/link': 'contributor',
  'PUT /indicators/:id/link': 'contributor',
  'POST /indicators/:id/values': 'contributor',
  'DELETE /indicators/values/:id': 'contributor',
  'POST /sources': 'contributor',
  'POST /sources/:id/scan': ['contributor', 'source'],
  'DELETE /sources/:id': ['contributor', 'source'],
  'POST /discovery/extract': 'contributor',
  'POST /questions/:id/answer': ['contributor', 'question'],
  'PUT /memory/docs/:section': 'contributor',
  'POST /pipeline/:id/stage': 'contributor',
  'POST /entities': 'contributor',
  'PATCH /entities/:id': ['contributor', 'entity'],
  'DELETE /entities/:id': ['contributor', 'entity'],
  'POST /relations': 'contributor',
  'DELETE /relations/:id': ['contributor', 'relation'],
  'DELETE /conversations/:id': ['contributor', 'conversation'],
  'POST /chat': 'contributor',
  'POST /missions/:id/approve': ['contributor', 'mission'],
  'POST /missions/:id/cancel': ['contributor', 'mission'],
  'POST /missions/:id/stop': ['contributor', 'mission'],
  'PUT /missions/:id/plan': ['contributor', 'mission'],
  'POST /workflows/validate': 'contributor',
  'POST /workflows/:id/start': 'contributor',
  'POST /tasks': 'contributor',
  'PATCH /tasks/:id': ['contributor', 'task'],
  'DELETE /tasks/:id': ['contributor', 'task'],
  'POST /tasks/:id/run': ['contributor', 'task'],
  'POST /runs/:id/rate': ['contributor', 'run'],
  'POST /decisions': 'contributor',
  'POST /reports': 'contributor',
  'PATCH /reports/:id': ['contributor', 'report'],
  'POST /reports/:id/refresh': ['contributor', 'report'],
  'DELETE /reports/:id': ['contributor', 'report'],
  'POST /routines/:id/run': ['contributor', 'routine'],
  'POST /routine-runs/:id/cancel': ['contributor', 'routineRun'],
  'PATCH /approvals/:id': ['contributor', 'approval'],
  'POST /approvals/:id/revise': ['contributor', 'approval'],
  'POST /results/collect': 'contributor',
  'POST /outcomes/:id': ['contributor', 'outcome'],
  'POST /outcomes/:id/skip': ['contributor', 'outcome'],
  'POST /insights/:id': ['contributor', 'insight'],
  'POST /insights/:id/apply': ['contributor', 'insight'],
  'POST /advisor/scan': 'contributor',
  'POST /advisor/review': 'contributor',
  'POST /advice': 'contributor',
  'POST /simulation/advance': 'contributor',

  // ── Valider et régler un business
  'POST /approvals/:id/decide': ['manager', 'approval'],
  'POST /approvals/:id/release': ['manager', 'approval'],
  'POST /missions/:id/continue': ['manager', 'mission'],
  'GET /reviews': 'manager',
  'POST /reviews': 'manager',
  'POST /reviews/:id/items': ['manager', 'reviewLink'],
  'POST /reviews/:id/invite': ['manager', 'reviewLink'],
  'DELETE /reviews/:id': ['manager', 'reviewLink'],
  'PATCH /business': 'manager',
  'POST /business/status': 'manager',
  'PUT /budget': 'manager',
  'POST /sources/:id/import-claude': ['manager', 'source'],
  'GET /onboarding/config': 'manager',
  'POST /onboarding/configure': 'manager',
  'POST /onboarding/propose': 'manager',
  'POST /onboarding/activate': 'manager',
  'POST /memory/index/rebuild': 'manager',
  'POST /agents': 'manager',
  'PATCH /agents/:slug': 'manager',
  'DELETE /agents/:slug': 'manager',
  'POST /agents/:slug/rollback': 'manager',
  'POST /agents/:slug/improve': 'manager',
  'POST /skills': 'manager',
  'PUT /skills/:slug': 'manager',
  'POST /workflows': 'manager',
  'POST /workflows/draft': 'manager',
  'PUT /workflows/:id': 'manager',
  'PATCH /workflows/:id': 'manager',
  'DELETE /workflows/:id': 'manager',
  'POST /workflows/:id/duplicate': 'manager',
  'POST /workflows/:id/reset': 'manager',
  'POST /routines': 'manager',
  'PATCH /routines/:id': ['manager', 'routine'],
  'DELETE /routines/:id': ['manager', 'routine'],
  'POST /hooks': 'manager',
  'PATCH /hooks/:id': ['manager', 'hook'],
  'DELETE /hooks/:id': ['manager', 'hook'],
  'DELETE /simulation': 'manager',

  // ── Administrer l'installation
  'POST /businesses': 'admin',
  'DELETE /business': 'admin',
  'POST /simulation/demo': 'admin',
  'GET /providers/balances': 'admin',
  'PUT /providers/:id/balance': 'admin',
  'PATCH /providers/:id': 'admin',
  'POST /providers/:id/test': 'admin',
  'GET /models/compare': 'admin',
  'PUT /routing': 'admin',
  'GET /routing/plan': 'admin',
  'PUT /routing/policy': 'admin',
  'GET /embeddings': 'admin',
  'PUT /embeddings': 'admin',
  'POST /connectors': 'admin',
  'PATCH /connectors/:slug': 'admin',
  'POST /connectors/:slug/refresh': 'admin',
  'DELETE /connectors/:slug': 'admin',
  'PUT /results/collect': 'admin',
  'PUT /advice/auto': 'admin',
  'PUT /settings': 'admin',
  'GET /report-brand': 'admin',
  'PUT /report-brand': 'admin',
  'POST /report-brand/preview': 'admin',
  'GET /database': 'admin',
  'GET /database/transfer': 'admin',
  'POST /database/test': 'admin',
  'POST /database/switch': 'admin',
  'GET /updates': 'admin',
  'POST /updates/check': 'admin',
  'PUT /updates/settings': 'admin',
  'POST /updates/install': 'admin',
  'GET /updates/job': 'admin',
  'POST /updates/restart': 'admin',
  'POST /updates/dismiss': 'admin',
  'GET /license': 'admin',
  'PUT /license': 'admin',
  'DELETE /license': 'admin',
  'PUT /license/businesses': 'admin',
  'GET /team': 'admin',
  'POST /team': 'admin',
  'DELETE /team': 'admin',
  'PUT /team/address': 'admin',
  'PUT /team/two-factor': 'admin',
  'GET /review-address': 'admin',
  'PUT /review-address': 'admin',
  'POST /team/members': 'admin',
  'PATCH /team/members/:id': 'admin',
  'DELETE /team/members/:id': 'admin',
  'POST /team/members/:id/invite': 'admin',
  'DELETE /team/members/:id/two-factor': 'admin',
}

export const roleRefused = (role: Role) => createError({ statusCode: 403, statusMessage: 'Forbidden', message: t('team.forbidden', { role: t(`team.roles.${role}`) }) })
const notFound = () => createError({ statusCode: 404, statusMessage: 'Not Found', message: t('errors.notFound') })

async function authorize(event: H3Event, person: Person, rule: Rule): Promise<void> {
  const [role, kind] = Array.isArray(rule) ? rule : [rule]
  if (!atLeast(person, role)) throw roleRefused(role)
  if (!kind || person.businesses === null) return
  const row = await OWNERS[kind](decodeURIComponent(getRouterParam(event, 'id') ?? ''))
  // Un objet d'un autre business ne se distingue pas d'un objet qui n'existe pas. Un objet
  // commun à plusieurs business (routine globale) demande l'accès à tous.
  if (!row || row.businessId === null || !sees(person, row.businessId)) throw notFound()
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

/** Routeur dont chaque route vérifie sa règle, puis s'exécute au nom de la personne qui appelle. */
export function protect(router: Router): { router: Router, check: () => void } {
  const seen = new Set<string>()
  const guarded: Record<string, unknown> = {}
  for (const method of METHODS) {
    guarded[method] = (path: string, handler: EventHandler) => {
      const key = `${method.toUpperCase()} ${path}`
      const rule = RULES[key]
      if (!rule) throw new Error(`Route sans règle d'accès : ${key} (voir server/core/roles.ts).`)
      seen.add(key)
      router[method](path, defineEventHandler((event) => {
        const person = event.context.person as Person | undefined
        if (!person) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
        return asPerson(person, async () => {
          await authorize(event, person, rule)
          return handler(event)
        })
      }))
      return guarded
    }
  }
  return {
    router: guarded as unknown as Router,
    check: () => {
      const unused = Object.keys(RULES).filter(key => !seen.has(key))
      if (unused.length) throw new Error(`Règles d'accès sans route : ${unused.join(', ')} (voir server/core/roles.ts).`)
    },
  }
}
