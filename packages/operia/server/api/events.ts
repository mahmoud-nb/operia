import { createEventStream, defineEventHandler } from 'h3'
import { personOf } from '../core/access'
import { subscribe } from '../core/bus'
import { atLeast, sees } from '../core/person'

// Flux d'événements en direct pour l'interface (Server-Sent Events).
export default defineEventHandler(async (event) => {
  const stream = createEventStream(event)
  // Droits relus à chaque envoi : le flux reste ouvert longtemps, et un accès peut être
  // retiré entre-temps. Chacun ne reçoit que les événements de ses business.
  const off = subscribe((busEvent) => {
    const person = personOf(event)
    if (!person) void stream.close()
    else if (busEvent.businessId ? sees(person, busEvent.businessId) : atLeast(person, 'admin')) void stream.push(JSON.stringify(busEvent))
    // Événement commun (équipe, fournisseurs) : l'interface doit se rafraîchir, sans en voir le détail.
    else if (!busEvent.businessId) void stream.push(JSON.stringify({ ...busEvent, actor: '', payload: {} }))
  })
  const heartbeat = setInterval(() => void (personOf(event) ? stream.push({ event: 'ping', data: '1' }) : stream.close()), 25_000)
  stream.onClosed(() => {
    off()
    clearInterval(heartbeat)
  })
  return stream.send()
})
