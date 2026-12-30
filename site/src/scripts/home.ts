import { stage, startStrings } from './cordes'

// Accueil : ce qui relie le défilement et la souris au contenu. Le dessin des cordes est à part.

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const $ = <T extends HTMLElement>(selector: string, scope: ParentNode = document) => scope.querySelector<T>(selector)
const $$ = <T extends HTMLElement>(selector: string, scope: ParentNode = document) => [...scope.querySelectorAll<T>(selector)]
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const redraw = () => document.dispatchEvent(new Event('operia:stage'))

const canvas = $<HTMLCanvasElement>('[data-strings]')
if (canvas) startStrings(canvas)

// ───────────── Titre en cascade ([rise]) ─────────────

const title = $('[data-rise]')
if (title && !reduced) {
  const spoken = document.createElement('span')
  spoken.className = 'sr'
  spoken.textContent = title.textContent
  const shown = document.createElement('span')
  shown.setAttribute('aria-hidden', 'true')
  let i = 0
  const split = (node: Node, into: HTMLElement) => {
    for (const child of [...node.childNodes]) {
      if (child instanceof HTMLElement) {
        const copy = child.cloneNode(false) as HTMLElement
        split(child, copy)
        into.append(copy)
        continue
      }
      for (const part of (child.textContent ?? '').split(/( +)/)) {
        if (!part) continue
        if (!part.trim()) {
          into.append(' ')
          continue
        }
        const word = document.createElement('span')
        word.className = 'word'
        for (const letter of part) {
          const ch = document.createElement('span')
          ch.className = 'ch'
          ch.style.setProperty('--i', String(i++))
          ch.textContent = letter
          word.append(ch)
        }
        into.append(word)
      }
    }
  }
  split(title, shown)
  title.classList.add('rise')
  title.replaceChildren(spoken, shown)
}

// ───────────── Mission : l'étape au milieu de l'écran ─────────────

const steps = $$('[data-step].step')
const view = $('[data-window]')
const state = $('[data-state]')
const typed = $('[data-typed]')
const STATES = view?.dataset.states?.split('|') ?? []
const sentence = typed?.textContent ?? ''
let step = -1
let typing = 0

function type() {
  if (!typed || reduced) return
  clearInterval(typing)
  let n = 0
  typed.textContent = '\u200b'
  typing = window.setInterval(() => {
    typed.textContent = sentence.slice(0, ++n)
    if (n >= sentence.length) clearInterval(typing)
  }, 34)
}

function follow() {
  // L'étape change quand son titre arrive à hauteur de lecture.
  const line = window.innerHeight * (window.innerWidth >= 960 ? 0.66 : 0.82)
  let next = 0
  steps.forEach((el, i) => {
    if (el.firstElementChild!.getBoundingClientRect().top < line) next = i
  })
  if (next === step) return
  step = next
  steps.forEach((el, i) => el.classList.toggle('is-active', i === next))
  if (view) view.dataset.step = String(next)
  if (state) state.textContent = STATES[next]!
}

if (view && 'IntersectionObserver' in window) {
  const once = new IntersectionObserver(([entry]) => {
    if (!entry!.isIntersecting) return
    once.disconnect()
    if (step <= 0) type()
  }, { threshold: 0.6 })
  once.observe(view)
}

// ───────────── Barrière ─────────────

const card = $('[data-card]')
if (card) {
  const section = card.closest<HTMLElement>('section')!
  const badge = $('[data-badge]', card)!
  const status = $('[data-status]', card)!
  const added = $('[data-added]', card)!
  const choices = $('[data-choices]', card)!
  const again = $('[data-again]', card)!
  const revise = $('[data-choice=revise]', card)!
  const say = JSON.parse(card.dataset.messages!) as Record<'approve' | 'working' | 'revised' | 'refuse' | 'reset', [label: string, text: string]>
  let raf = 0

  function open(to: number, ms: number) {
    cancelAnimationFrame(raf)
    if (reduced) {
      stage.open = to
      return redraw()
    }
    const from = stage.open
    const start = performance.now()
    const tick = (now: number) => {
      const t = clamp((now - start) / ms)
      stage.open = from + (to - from) * (1 - Math.pow(1 - t, 2.4))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
  }

  function show(name: string, [label, text]: [string, string], done: boolean) {
    card!.dataset.state = name
    badge.textContent = label
    status.textContent = text
    choices.hidden = done
    again.hidden = !done
  }

  const actions: Record<string, () => void> = {
    approve() {
      show('approved', say.approve, true)
      section.dataset.open = ''
      open(1, 1900)
    },
    revise() {
      show('working', say.working, false)
      choices.hidden = true
      stage.turn = reduced ? 0 : 1
      window.setTimeout(() => {
        stage.turn = 0
        added.hidden = false
        revise.hidden = true
        show('waiting', say.revised, false)
        $('[data-choice=approve]', card)!.focus({ preventScroll: true })
      }, reduced ? 0 : 1700)
    },
    refuse() {
      show('refused', say.refuse, true)
    },
    reset() {
      added.hidden = true
      revise.hidden = false
      show('waiting', say.reset, false)
      delete section.dataset.open
      open(0, 700)
      $('[data-choice=approve]', card)!.focus({ preventScroll: true })
    },
  }
  card.addEventListener('click', (event) => {
    const choice = (event.target as Element).closest<HTMLElement>('[data-choice]')?.dataset.choice
    if (choice) actions[choice]?.()
    if (choice && !again.hidden) $('[data-choice=reset]', card)!.focus({ preventScroll: true })
  })
}

// ───────────── Portée des agents ─────────────

const detail = $('[data-detail]')
const agents = $$<HTMLButtonElement>('[data-agent]')
if (detail) {
  const name = $('[data-name]', detail)!
  const text = $('[data-text]', detail)!
  const skills = $('[data-skills]', detail)!
  const pick = (button: HTMLButtonElement) => {
    if (button.getAttribute('aria-pressed') === 'true' && stage.agent === Number(button.dataset.agent)) return
    agents.forEach(b => b.setAttribute('aria-pressed', String(b === button)))
    stage.agent = Number(button.dataset.agent)
    name.textContent = button.dataset.title!
    text.textContent = button.dataset.description!
    skills.replaceChildren(...button.dataset.skills!.split('|').map((label) => {
      const li = document.createElement('li')
      li.textContent = label
      return li
    }))
    redraw()
  }
  for (const button of agents) {
    button.addEventListener('pointerenter', event => event.pointerType !== 'touch' && pick(button))
    button.addEventListener('focus', () => pick(button))
    button.addEventListener('click', () => pick(button))
  }
  stage.agent = 1
}

// ───────────── Tarifs : les cordes de l'offre survolée ─────────────

for (const plan of $$('[data-plan]')) {
  const light = (on: boolean) => {
    stage.offer = on ? Number(plan.dataset.plan) : -1
    redraw()
  }
  plan.addEventListener('pointerenter', event => event.pointerType !== 'touch' && light(true))
  plan.addEventListener('pointerleave', () => light(false))
  plan.addEventListener('focusin', () => light(true))
  plan.addEventListener('focusout', () => light(false))
}

// ───────────── Défilement : boucle, écrans, lignes de noms ─────────────

const loop = $('[data-loop]')
const phases = $$('[data-phase]')
const gallery = $('[data-gallery]')
const track = $('[data-track]')
const viewport = $('[data-viewport]')
const slides = $$('[data-slide]')
const topbar = $('[data-topbar]')
const end = $('[data-end]')
const drifts = $$('[data-drift]')
const wide = window.matchMedia('(min-width: 960px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)')

function scroll() {
  follow()
  const h = window.innerHeight
  if (end) topbar?.classList.toggle('on-field', end.getBoundingClientRect().top < 40)

  if (loop && !reduced) {
    const box = loop.getBoundingClientRect()
    const t = clamp(-box.top / (box.height - h))
    stage.loop = clamp(t * 1.08)
    const phase = Math.min(phases.length - 1, Math.floor(stage.loop * phases.length))
    phases.forEach((el, i) => el.classList.toggle('is-active', i === phase))
  }
  else stage.loop = 1

  if (gallery && track) {
    if (wide.matches) {
      const box = gallery.getBoundingClientRect()
      const t = clamp(-box.top / (box.height - h))
      track.style.transform = `translate3d(${-t * (track.scrollWidth - window.innerWidth)}px, 0, 0)`
    }
    else track.style.transform = ''
  }

  if (reduced) return
  for (const el of slides) {
    const box = el.parentElement!.getBoundingClientRect()
    if (box.top > h * 1.2 || box.bottom < -h * 0.2) continue
    const t = (h - box.top) / (h + box.height)
    const third = el.scrollWidth / 3
    el.style.transform = `translate3d(${Number(el.dataset.slide) < 0 ? -third * (0.1 + t * 0.75) : -third * (1.05 - t * 0.75)}px, 0, 0)`
  }
  for (const el of drifts) {
    const box = el.parentElement!.getBoundingClientRect()
    if (box.top > h * 1.3 || box.bottom < -h * 0.3) continue
    el.style.transform = `translate3d(0, ${(box.top + box.height / 2 - h / 2) * Number(el.dataset.drift)}px, 0)`
  }
}

let asked = false
const later = () => {
  if (asked) return
  asked = true
  requestAnimationFrame(() => {
    asked = false
    scroll()
  })
}
window.addEventListener('scroll', later, { passive: true })
window.addEventListener('resize', later)
void document.fonts.ready.then(later)
scroll()

// Au clavier, la galerie épinglée avance avec les flèches : elle fait défiler la page.
viewport?.addEventListener('keydown', (event) => {
  if (!wide.matches || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
  event.preventDefault()
  window.scrollBy({ top: (event.key === 'ArrowRight' ? 1 : -1) * window.innerHeight * 0.62, behavior: 'smooth' })
})

// ───────────── Souris : lueur, boutons aimantés, captures inclinées ─────────────

if (!reduced && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const halo = $('[data-halo]')
  const magnets = $$('[data-magnet]')
  const tilts = $$('[data-tilt]')
  let x = 0, y = 0, hx = 0, hy = 0, running = false

  const glide = () => {
    hx += (x - hx) * 0.09
    hy += (y - hy) * 0.09
    halo!.style.transform = `translate3d(${hx}px, ${hy}px, 0)`
    if (Math.abs(x - hx) + Math.abs(y - hy) > 0.5) requestAnimationFrame(glide)
    else running = false
  }

  window.addEventListener('pointermove', (event) => {
    x = event.clientX
    y = event.clientY
    if (halo) {
      if (!halo.classList.contains('is-on')) {
        hx = x
        hy = y
        halo.classList.add('is-on')
      }
      if (!running) {
        running = true
        requestAnimationFrame(glide)
      }
    }
    for (const el of magnets) {
      const box = el.getBoundingClientRect()
      if (box.bottom < 0 || box.top > window.innerHeight) continue
      const mx = x - (box.left + box.width / 2)
      const my = y - (box.top + box.height / 2)
      const near = Math.abs(mx) < box.width / 2 + 36 && Math.abs(my) < box.height / 2 + 36
      el.style.translate = near ? `${mx * 0.16}px ${my * 0.24}px` : ''
    }
    for (const el of tilts) {
      const box = el.getBoundingClientRect()
      if (box.right < 0 || box.left > window.innerWidth || box.bottom < 0 || box.top > window.innerHeight) continue
      el.style.setProperty('--ry', `${clamp((x - box.left - box.width / 2) / box.width, -1, 1) * 5}deg`)
      el.style.setProperty('--rx', `${clamp((y - box.top - box.height / 2) / box.height, -1, 1) * -4}deg`)
    }
  }, { passive: true })
}
