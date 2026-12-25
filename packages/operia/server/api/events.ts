import { createEventStream, defineEventHandler } from 'h3'
import { isOwner } from '../core/access'
import { subscribe } from '../core/bus'

// Flux d'événements en direct pour l'interface (Server-Sent Events).
export default defineEventHandler(async (event) => {
  const stream = createEventStream(event)
  const off = subscribe((busEvent) => {
    void stream.push(JSON.stringify(busEvent))
  })
  // Le flux reste ouvert longtemps : il s'arrête si ce navigateur a été déconnecté entre-temps.
  const heartbeat = setInterval(() => void (isOwner(event) ? stream.push({ event: 'ping', data: '1' }) : stream.close()), 25_000)
  stream.onClosed(() => {
    off()
    clearInterval(heartbeat)
  })
  return stream.send()
})
