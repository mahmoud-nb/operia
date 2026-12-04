// Halo qui suit le pointeur sur les cartes marquées `.lm-spotlight` (effet Lumen).
// Un seul écouteur pour toute l'application ; ignoré sur écran tactile et si
// l'utilisateur préfère réduire les animations.
export default defineNuxtPlugin(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let frame = 0
  let x = -1e4
  let y = -1e4
  const update = () => {
    frame = 0
    for (const element of document.querySelectorAll<HTMLElement>('.lm-spotlight')) {
      const box = element.getBoundingClientRect()
      if (x < box.left - 200 || x > box.right + 200 || y < box.top - 200 || y > box.bottom + 200) continue
      element.style.setProperty('--mx', `${x - box.left}px`)
      element.style.setProperty('--my', `${y - box.top}px`)
    }
  }
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return
    x = event.clientX
    y = event.clientY
    frame ||= requestAnimationFrame(update)
  }, { passive: true })
})
