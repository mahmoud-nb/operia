import { guide } from '../guide'
import { createDemo } from '../simulation/demo'
import { advance, clearSimulation, worldView } from '../simulation/world'
import { h, type Router } from './helpers'

// Guide « prochaine action » et marché simulé (temps qui avance, démonstration).
export function registerSimulationApi(r: Router): void {
  r.get('/guide', h(async ({ business }) => guide((await business()).id)))

  r.get('/simulation', h(async ({ business }) => worldView((await business()).id)))

  r.post('/simulation/advance', h(async ({ business, body }) => {
    const { id } = await business()
    await advance(id, Number(body.days))
    return worldView(id)
  }))

  r.delete('/simulation', h(async ({ business }) => clearSimulation((await business()).id)))

  r.post('/simulation/demo', h(async ({ body }) => createDemo(typeof body.language === 'string' ? body.language : undefined)))
}
