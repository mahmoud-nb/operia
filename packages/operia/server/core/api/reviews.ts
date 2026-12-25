import { emit } from '../bus'
import { reviewAddress } from '../review-address'
import { addToReviewLink, createReviewLink, publicAddress, reviewInvite, reviewLinks, revokeReviewLink, setReviewAddress } from '../reviews'
import { h, type Router } from './helpers'

const addresses = () => ({ address: reviewAddress(), used: publicAddress() })

/** Liens de relecture envoyés aux clients. La page qu'ils ouvrent est servie par server/routes/review.ts. */
export function registerReviews(r: Router): void {
  r.get('/reviews', h(async ({ business }) => reviewLinks((await business()).id)))

  r.post('/reviews', h(async ({ business, body }) => createReviewLink((await business()).id, body)))

  r.post('/reviews/:id/items', h(async ({ param, body }) => addToReviewLink(param('id'), body)))

  // POST : le code donne accès aux contenus, il ne doit pas rester dans un cache.
  r.post('/reviews/:id/invite', h(async ({ param }) => reviewInvite(param('id'))))

  r.delete('/reviews/:id', h(async ({ param }) => revokeReviewLink(param('id'))))

  r.get('/review-address', h(() => addresses()))

  r.put('/review-address', h(async ({ body }) => {
    setReviewAddress(body.address)
    await emit('review.address', { title: reviewAddress() }, { actor: 'user' })
    return addresses()
  }))
}
