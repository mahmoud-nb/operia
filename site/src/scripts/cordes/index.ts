import { createRenderer, type Palette } from './gl'
import { scenes, smooth, type Frame, type Line, type Scene } from './scenes'

export { stage } from './scenes'

// Moteur des cordes. À chaque image : la scène de la section visible donne la position de
// repos de chaque point ; un petit modèle de corde vibrante y ajoute le passage de la
// souris (ou du doigt) ; WebGL dessine le tout. D'une section à l'autre, les formes se fondent.

const DARK: Palette = [[0.12, 0.17, 0.72], [0.36, 0.5, 1], [0.78, 0.9, 1], [1, 0.62, 0.34]]
const LIGHT: Palette = [[0.62, 0.68, 0.95], [0.2, 0.32, 0.94], [0.07, 0.12, 0.46], [0.87, 0.36, 0.06]]
const WHITE: Palette = [[0.62, 0.72, 1], [0.8, 0.87, 1], [1, 1, 1], [1, 0.8, 0.6]]

// La forme suivante commence quand sa section occupe un cinquième de l'écran, et finit près du haut.
const START = 0.82
const SPAN = 0.66

export function startStrings(canvas: HTMLCanvasElement): void {
  const renderer = createRenderer(canvas)
  const sections = [...document.querySelectorAll<HTMLElement>('[data-scene]')].filter(el => scenes[el.dataset.scene!])
  if (!renderer || !sections.length) {
    canvas.remove()
    return
  }
  const acts: Scene[] = sections.map(el => scenes[el.dataset.scene!]!())
  const still = window.matchMedia('(prefers-reduced-motion: reduce)')

  const f: Frame = { w: 0, h: 0, t: 0, scroll: 0, mobile: false, lines: 0, samples: 0, perAgent: 0, px: 0, py: 0 }
  let lines: Line[] = []
  let points = new Float32Array(0)
  // Écart de chaque point à sa position de repos, et vitesse de cet écart.
  let dx = new Float32Array(0), dy = new Float32Array(0), vx = new Float32Array(0), vy = new Float32Array(0)

  function resize() {
    const w = window.innerWidth
    // Hauteur stable sur mobile, où la barre d'adresse apparaît et disparaît.
    const h = Math.max(canvas.clientHeight, window.innerHeight)
    const mobile = w < 760
    const perAgent = mobile ? 3 : 6
    const samples = mobile ? 84 : 132
    if (perAgent !== f.perAgent || samples !== f.samples) {
      const count = perAgent * 12
      lines = Array.from({ length: count }, (_, i) => ({
        s: i / (count - 1),
        v: i / (count - 1) * 2 - 1,
        agent: Math.floor(i / perAgent),
        k: i % perAgent,
        r: (Math.sin(i * 127.1) * 43758.5453) % 1 * 0.5 + 0.5,
      }))
      const total = count * samples
      points = new Float32Array(total * 4)
      dx = new Float32Array(total)
      dy = new Float32Array(total)
      vx = new Float32Array(total)
      vy = new Float32Array(total)
      Object.assign(f, { perAgent, samples, lines: count })
    }
    Object.assign(f, { w, h, mobile })
    renderer!.resize(w, h, Math.min(window.devicePixelRatio || 1, 2))
  }

  // ───────────── Souris et doigt ─────────────

  const pointer = { x: -9999, y: -9999, lastX: -9999, lastY: -9999, vx: 0, vy: 0, live: 0 }
  function move(x: number, y: number) {
    if (pointer.x < -999) {
      pointer.lastX = x
      pointer.lastY = y
    }
    pointer.x = x
    pointer.y = y
    pointer.live = 1
  }
  window.addEventListener('pointermove', e => move(e.clientX, e.clientY), { passive: true })
  window.addEventListener('touchmove', e => move(e.touches[0]!.clientX, e.touches[0]!.clientY), { passive: true })
  window.addEventListener('touchend', () => { pointer.x = -9999 }, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => { pointer.x = -9999 })

  function vibrate() {
    const { samples } = f
    const count = lines.length
    const active = pointer.x > -999
    const pvx = Math.max(-40, Math.min(40, pointer.vx))
    const pvy = Math.max(-40, Math.min(40, pointer.vy))
    const reach = f.mobile ? 80 : 130
    for (let i = 0; i < count; i++) {
      const start = i * samples
      for (let j = 0; j < samples; j++) {
        const n = start + j
        const before = j ? n - 1 : n
        const after = j < samples - 1 ? n + 1 : n
        // Une corde : elle tire sur ses voisines, revient à sa place et s'amortit.
        vx[n] = (vx[n]! + (dx[before]! + dx[after]! - 2 * dx[n]!) * 0.3 - dx[n]! * 0.022) * 0.93
        vy[n] = (vy[n]! + (dy[before]! + dy[after]! - 2 * dy[n]!) * 0.3 - dy[n]! * 0.022) * 0.93
        if (!active) continue
        const ex = points[n * 4]! - pointer.x
        const ey = points[n * 4 + 1]! - pointer.y
        if (ex > reach || ex < -reach || ey > reach || ey < -reach) continue
        const d = Math.sqrt(ex * ex + ey * ey) + 0.01
        if (d > reach) continue
        const near = 1 - d / reach
        const push = near * near
        vx[n]! += push * (pvx * 0.085 + ex / d * 1.1)
        vy[n]! += push * (pvy * 0.085 + ey / d * 1.1)
      }
    }
    for (let n = 0; n < dx.length; n++) {
      dx[n]! += vx[n]!
      dy[n]! += vy[n]!
    }
  }

  // ───────────── Image ─────────────

  const a = new Float32Array(4)
  const b = new Float32Array(4)
  let lastScroll = window.scrollY
  let light = document.documentElement.dataset.theme === 'light'
  new MutationObserver(() => {
    light = document.documentElement.dataset.theme === 'light'
    if (still.matches) request()
  }).observe(document.documentElement, { attributeFilter: ['data-theme'] })

  function draw() {
    // Section courante, et celle dont on vient si le passage n'est pas fini.
    let current = 0
    let tops = 0
    for (let i = 0; i < sections.length; i++) {
      const top = sections[i]!.getBoundingClientRect().top
      if (i === 0 || top < f.h * START) {
        current = i
        tops = top
      }
    }
    const t = current === 0 ? 1 : Math.min(1, Math.max(0, (START - tops / f.h) / SPAN))
    const to = acts[current]!
    const from = t < 1 ? acts[current - 1]! : null
    to.prepare(f, sections[current]!)
    from?.prepare(f, sections[current - 1]!)

    const { samples } = f
    const jitter = Math.min(Math.abs(f.scroll), 60)
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!
      const k = from ? smooth(0, 1, Math.min(1, Math.max(0, t * 1.4 - 0.4 * l.s))) : 1
      for (let j = 0; j < samples; j++) {
        const u = j / (samples - 1)
        const n = i * samples + j
        to.point(f, l, u, b)
        if (from && k < 1) {
          from.point(f, l, u, a)
          for (let c = 0; c < 4; c++) b[c] = a[c]! + (b[c]! - a[c]!) * k
        }
        points[n * 4] = b[0]! + dx[n]!
        points[n * 4 + 1] = b[1]! + dy[n]! + Math.sin(u * 14 + l.r * 6 + f.t * 6) * jitter * 0.09
        // Une corde qui bouge s'éclaire.
        const stir = Math.min(1, (Math.abs(vx[n]!) + Math.abs(vy[n]!)) * 0.09)
        points[n * 4 + 2] = b[2]! + stir * 0.45
        points[n * 4 + 3] = b[3]! < 2 ? Math.min(2, b[3]! + stir * 0.7) : b[3]!
      }
    }

    const isEnd = sections[current]!.dataset.scene === 'wordmark'
    const end = isEnd ? smooth(0.35, 0.8, t) : 0
    const base = light ? LIGHT : DARK
    const palette = end ? base.map((c, i) => c.map((v, j) => v + (WHITE[i]![j]! - v) * end) as [number, number, number]) : base
    renderer!.draw(points, samples, lines.length, palette, !light && end < 0.5, f.mobile ? 1 : 1.1, light && end < 0.5 ? 0.9 : 1)
  }

  let before = performance.now()
  let owed = 0
  function frame(now: number) {
    const dt = Math.min(0.05, (now - before) / 1000)
    before = now
    f.t += dt
    // La vibration avance à pas fixes : même allure à 60 et à 144 images par seconde.
    owed = Math.min(owed + dt * 60, 3)
    pointer.vx += ((pointer.x > -999 ? pointer.x - pointer.lastX : 0) - pointer.vx) * 0.5
    pointer.vy += ((pointer.x > -999 ? pointer.y - pointer.lastY : 0) - pointer.vy) * 0.5
    pointer.lastX = pointer.x
    pointer.lastY = pointer.y
    if (pointer.x > -999) {
      f.px += (pointer.x / f.w * 2 - 1 - f.px) * 0.05
      f.py += (pointer.y / f.h * 2 - 1 - f.py) * 0.05
    }
    const y = window.scrollY
    // Un saut vers une ancre ne doit pas secouer les cordes.
    f.scroll += (Math.max(-90, Math.min(90, y - lastScroll)) - f.scroll) * 0.18
    lastScroll = y
    while (owed >= 1) {
      vibrate()
      owed--
    }
    draw()
    requestAnimationFrame(frame)
  }

  // Animations réduites : une image fixe, redessinée seulement quand la page défile.
  let asked = false
  function request() {
    if (asked) return
    asked = true
    requestAnimationFrame(() => {
      asked = false
      f.scroll = 0
      draw()
    })
  }

  resize()
  window.addEventListener('resize', () => {
    resize()
    if (still.matches) request()
  })
  canvas.classList.add('is-on')
  if (still.matches) {
    f.t = 4
    request()
    window.addEventListener('scroll', request, { passive: true })
    void document.fonts.ready.then(request)
    document.addEventListener('operia:stage', request)
  }
  else requestAnimationFrame(frame)
}
