import { cancelRun, createRoutine, deleteRoutine, getRoutine, listRoutines, runRoutine, updateRoutine } from '../routines'
import { h, type Router } from './helpers'

/** Routines : définition, activation, lancement et passages. */
export function registerRoutines(r: Router): void {
  r.get('/routines', h(async ({ business }) => listRoutines((await business()).id)))

  /** Toujours créée arrêtée. */
  r.post('/routines', h(async ({ business, body }) => getRoutine((await createRoutine((await business()).id, body, body.template ? 'template' : 'user')).id)))

  r.get('/routines/:id', h(({ param }) => getRoutine(param('id'))))

  r.patch('/routines/:id', h(async ({ business, param, body }) => {
    await updateRoutine(param('id'), (await business()).id, body)
    return getRoutine(param('id'))
  }))

  r.delete('/routines/:id', h(async ({ business, param }) => deleteRoutine(param('id'), (await business()).id)))

  r.post('/routines/:id/run', h(({ param }) => runRoutine(param('id'))))

  r.post('/routine-runs/:id/cancel', h(({ param }) => cancelRun(param('id'))))
}
