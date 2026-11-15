import { createEventStream, defineEventHandler } from 'h3'
import { subscribe } from '../core/bus'

// Flux d'événements en direct pour l'interface (Server-Sent Events).
export default defineEventHandler(async (event) => {
  const stream = createEventStream(event)
  const off = subscribe((busEvent) => {
    void stream.push(JSON.stringify(busEvent))
  })
  const heartbeat = setInterval(() => void stream.push({ event: 'ping', data: '1' }), 25_000)
  stream.onClosed(() => {
    off()
    clearInterval(heartbeat)
  })
  return stream.send()
})
