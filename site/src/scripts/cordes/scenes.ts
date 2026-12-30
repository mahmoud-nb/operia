// Les scènes : chacune dit où passe une corde (0 à N) à un endroit donné (u de 0 à 1).
// Douze faisceaux : l'orchestrateur (0) et les onze agents. Les scènes s'accrochent aux
// éléments de la page, mesurés à chaque image : les lignes suivent donc la mise en page.

export interface Frame {
  w: number
  h: number
  /** Secondes écoulées. */
  t: number
  /** Vitesse de défilement lissée, en pixels par image. */
  scroll: number
  mobile: boolean
  lines: number
  samples: number
  perAgent: number
  /** Pointeur, de -1 à 1, lissé. */
  px: number
  py: number
}

export interface Line {
  /** Position dans l'ensemble : 0 à 1, puis -1 à 1. */
  s: number
  v: number
  agent: number
  k: number
  /** Hasard stable, propre à la corde. */
  r: number
}

/** Sortie d'une scène : x, y (pixels de la fenêtre), opacité, teinte (0 à 2 froid, 3 : vous). */
export type Out = Float32Array

export interface Scene {
  prepare(f: Frame, section: HTMLElement): void
  point(f: Frame, l: Line, u: number, out: Out): void
}

/** État partagé avec l'interface de la page. */
export const stage = {
  /** Barrière : 0 fermée, 1 ouverte. `turn` : retour vers l'agent (correction demandée). */
  open: 0,
  openTarget: 0,
  turn: 0,
  /** Agent mis en avant dans la portée (-1 : aucun). */
  agent: -1,
  /** Offre survolée (-1 : aucune). */
  offer: -1,
  /** Avancement de la boucle, 0 à 1. */
  loop: 0,
}

const TAU = Math.PI * 2
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

const cache = new WeakMap<HTMLElement, Map<string, HTMLElement[]>>()
function find(section: HTMLElement, selector: string): HTMLElement[] {
  let map = cache.get(section)
  if (!map) cache.set(section, map = new Map())
  let list = map.get(selector)
  if (!list) map.set(selector, list = [...section.querySelectorAll<HTMLElement>(selector)])
  return list
}
const box = (section: HTMLElement, selector: string) => (find(section, selector)[0] ?? section).getBoundingClientRect()

// ───────────── Ouverture : tout converge vers un point, puis repart ─────────────

const hero = (): Scene => {
  let fx = 0, fy = 0, reach = 1, tall = 1, quiet = 0
  return {
    prepare(f, section) {
      const focus = box(section, '[data-focus]')
      fx = focus.left + focus.width / 2 + f.px * 18
      fy = focus.top + focus.height / 2 + f.py * 14
      reach = f.mobile ? f.w * 0.62 : Math.max(f.w * 0.42, 420)
      tall = f.mobile ? f.h * 0.34 : f.h * 0.62
      const text = box(section, '[data-quiet]')
      quiet = focus.left > text.left + 40 ? text.right : -1
    },
    point(f, l, u, out) {
      const x = f.w * (-0.06 + u * 1.12)
      const d = (x - fx) / reach
      const far = Math.sqrt(d * d + 0.004)
      const turn = d * 2.1 + f.t * 0.16 + l.r * 0.25
      const c = Math.cos(turn)
      const z = Math.sin(turn) * l.v
      const spread = tall * (0.03 + 0.72 * Math.pow(far, 1.18))
      out[0] = x
      out[1] = fy - d * f.h * 0.1 + spread * l.v * c + Math.sin(d * 3.2 + f.t * 0.45 + l.v * 2.4) * tall * 0.07 * far
      const depth = Math.pow((z + 1) / 2, 1.5)
      const core = Math.exp(-(d * d) / 0.012)
      let alpha = 0.1 + 0.62 * depth + core * 0.25
      if (quiet > 0) alpha *= mix(0.2, 1, smooth(quiet - f.w * 0.2, quiet + 60, x))
      out[2] = alpha * smooth(-0.02, 0.1, u) * smooth(1.02, 0.94, u)
      out[3] = 0.35 + depth * 1.1 + core * 0.8
    },
  }
}

// ───────────── Mission : un faisceau vertical, allumé jusqu'à l'étape lue ─────────────

const mission = (): Scene => {
  let cx = 0, top = 0, bottom = 0, half = 0, head = 0
  return {
    prepare(f, section) {
      const rail = box(section, '[data-rail]')
      cx = rail.left + rail.width / 2
      top = rail.top
      bottom = rail.bottom
      half = f.mobile ? 5 : 20
      head = f.h * 0.56
    },
    point(f, l, u, out) {
      const y = f.h * (-0.06 + u * 1.12)
      const outside = Math.max(0, top - y, y - bottom)
      const wave = Math.cos(y * 0.0052 + f.t * 0.4 + l.r * 0.4)
      const z = Math.sin(y * 0.0052 + f.t * 0.4) * l.v
      out[0] = cx + l.v * (half + outside * 0.9) * wave
      out[1] = y
      const lit = smooth(head + 24, head - 60, y)
      const tip = Math.exp(-Math.pow((y - head) / 46, 2))
      out[2] = (0.07 + lit * (0.2 + 0.34 * (z + 1) / 2) + tip * 0.35) * (f.mobile ? 0.8 : 1)
      out[3] = 0.5 + lit * 0.7 + tip * 1
    },
  }
}

// ───────────── Barrière : les cordes attendent votre accord ─────────────

const gate = (): Scene => {
  let top = 0, height = 0, gx = 0
  return {
    prepare(_, section) {
      const zone = box(section, '[data-zone]')
      const line = box(section, '[data-gate]')
      top = zone.top
      height = zone.height
      gx = line.left + line.width / 2
    },
    point(f, l, u, out) {
      const x = f.w * (-0.04 + u * 1.08)
      const before = gx - x
      const closed = 1 - stage.open
      const lane = (l.agent + 0.5 + (l.k / f.perAgent - 0.5) * 0.42) / 12
      let y = top + height * lane + Math.sin(x * 0.006 + f.t * 0.7 + l.agent) * 5
      // Contre la barrière, la corde tendue tremble ; après une demande de correction, elle recule.
      if (before > 0) {
        y += Math.sin(f.t * 24 + l.r * 40) * Math.exp(-before / 70) * 2.6 * closed
        y += Math.sin(before * 0.02 - f.t * 9 + l.agent) * 16 * stage.turn * Math.exp(-before / 340)
      }
      out[0] = x
      out[1] = y
      const speed = 150 + l.r * 90
      const span = f.w * 0.62
      if (before > 0) {
        const pulse = (f.t * speed * (stage.turn > 0.5 ? -1 : 1) + l.agent * 173 + l.k * 14) % span
        const at = gx - span + (pulse < 0 ? pulse + span : pulse)
        const glow = Math.exp(-Math.pow((x - at) / 62, 2))
        const press = Math.exp(-before / 26) * closed
        out[2] = 0.16 + glow * 0.75 + press * 0.55
        out[3] = 0.8 + glow * 1.1 + press * 0.9 + stage.turn * 1.1 * Math.exp(-before / 300)
      }
      else {
        const front = stage.open * (f.w * 1.1 - gx)
        const passed = smooth(front + 40, front - 60, -before)
        const at = (f.t * speed + l.agent * 91 + l.k * 14) % Math.max(f.w - gx + 120, 1)
        const glow = Math.exp(-Math.pow((-before - at) / 62, 2))
        const edge = Math.exp(-Math.pow((-before - front) / 60, 2)) * smooth(0, 0.02, stage.open) * closed
        out[2] = 0.05 + passed * (0.2 + glow * 0.75) + edge * 0.8
        out[3] = mix(0.4, 3, Math.max(passed, edge))
      }
    },
  }
}

// ───────────── Équipe : une portée, une ligne par métier ─────────────

const team = (): Scene => {
  const rows: { y: number, left: number }[] = []
  const placeOf: { row: number, order: number }[] = []
  let nx = 0, ny = 0, fan = 0, from = 0, to = 0
  return {
    prepare(_, section) {
      const list = find(section, '[data-staff]')
      if (!placeOf.length) {
        placeOf.push({ row: -1, order: 0 })
        list.forEach((row, index) => {
          (row.dataset.staff ?? '').split(',').forEach((agent, order) => { placeOf[Number(agent)] = { row: index, order } })
        })
      }
      list.forEach((row, index) => {
        const line = box(row, '[data-line]')
        rows[index] = { y: line.top + line.height / 2, left: line.left }
      })
      const node = box(section, '[data-node]')
      nx = node.right
      ny = node.top + node.height / 2
      fan = node.width ? 1 : 0
      from = nx - 20
      to = (rows[0]?.left ?? nx) + 24
    },
    point(f, l, u, out) {
      let x = f.w * (-0.04 + u * 1.08)
      // La moitié des points sert à l'éventail, pour des courbes sans facettes.
      if (fan) x = u < 0.2 ? mix(-40, from, u / 0.2) : u < 0.7 ? mix(from, to, (u - 0.2) / 0.5) : mix(to, f.w + 40, (u - 0.7) / 0.3)
      const place = placeOf[l.agent] ?? { row: 0, order: 0 }
      const index = place.row < 0 ? l.k % rows.length : place.row
      const row = rows[index] ?? { y: 0, left: 0 }
      const gap = f.mobile ? 2.4 : 2.6
      const rank = place.row < 0 ? -1.4 : place.order * f.perAgent + l.k
      let y = row.y + rank * gap
      if (fan) {
        const open = smooth(nx, row.left, x)
        y = mix(ny + l.v * (4 + 5 * Math.sin(x * 0.008 + f.t * 0.6 + l.r * 6)), y, open)
      }
      out[0] = x
      out[1] = y + Math.sin(x * 0.004 + f.t * 0.5 + index) * 1.6
      const hot = stage.agent === l.agent ? 1 : 0
      const dim = stage.agent >= 0 && !hot ? 0.55 : 1
      const pulse = Math.exp(-Math.pow((x - ((f.t * 170 + index * 260 + place.order * 90) % (f.w * 1.5))) / 90, 2))
      out[2] = (0.2 + 0.25 * pulse) * dim + hot * 0.6
      out[3] = Math.min(2, 0.85 + pulse * 0.6 + hot * 1.1)
    },
  }
}

// ───────────── Boucle : un ruban torsadé qui se referme ─────────────

const loop = (): Scene => {
  let cx = 0, cy = 0, radius = 0, width = 0, shown = 1
  return {
    prepare(f, section) {
      const ring = box(section, '[data-ring]')
      shown = ring.width ? 1 : 0
      cx = ring.left + ring.width / 2 + f.px * 10
      cy = ring.top + ring.height / 2 + f.py * 10
      radius = ring.width / 2 * 0.86
      width = radius * (f.mobile ? 0.17 : 0.15)
    },
    point(f, l, u, out) {
      const a = u * TAU
      const twist = a * 1.5 + f.t * 0.3
      const z = Math.sin(twist) * l.v
      const r = radius + l.v * width * Math.cos(twist) + Math.sin(a * 3 + f.t * 0.8 + l.r * 2) * 2
      out[0] = cx + Math.sin(a) * r
      out[1] = cy - Math.cos(a) * r
      const at = clamp(stage.loop)
      const closed = smooth(0.9, 1, at)
      const lit = smooth(at + 0.004, at - 0.012, u) * mix(smooth(0, 0.09, u), 1, closed) * (1 - closed) + closed
      const tip = Math.exp(-Math.pow((u - at) / 0.018, 2)) * smooth(0, 0.05, at) * (1 - closed)
      const depth = (z + 1) / 2
      // La part de l'anneau qui vous revient : valider.
      const you = smooth(0.185, 0.205, u) * smooth(0.415, 0.395, u) * lit
      out[2] = (0.05 + depth * 0.07 + lit * (0.14 + depth * 0.5) + tip * 0.35) * shown
      out[3] = mix(0.5 + depth * 0.8 + tip, 3, you)
    },
  }
}

// ───────────── Écrans : de longues vagues derrière les captures ─────────────

const waves = (): Scene => {
  let top = 0, height = 0, shift = 0
  return {
    prepare(_, section) {
      const r = section.getBoundingClientRect()
      const pinned = box(section, '[data-pin]')
      top = pinned.top
      height = pinned.height
      shift = r.top * 0.004
    },
    point(f, l, u, out) {
      const x = f.w * (-0.04 + u * 1.08)
      out[0] = x
      out[1] = top + height * (0.08 + 0.84 * l.s)
        + Math.sin(x * 0.0034 + shift + l.v * 1.6) * height * 0.09
        + Math.sin(x * 0.0011 - shift * 0.6 + f.t * 0.2) * height * 0.07
      out[2] = 0.09 + 0.12 * (0.5 + 0.5 * Math.sin(x * 0.0034 + shift + l.v * 1.6 + 1.2))
      out[3] = 0.6
    },
  }
}

// ───────────── Modèles : une corde tendue entre deux lignes de noms ─────────────

const taut = (): Scene => {
  let y0 = 0
  return {
    prepare(_, section) {
      const r = box(section, '[data-taut]')
      y0 = r.top + r.height / 2
    },
    point(f, l, u, out) {
      const x = f.w * (-0.04 + u * 1.08)
      const belly = Math.sin(clamp(u) * Math.PI)
      out[0] = x
      out[1] = y0 + l.v * (f.mobile ? 5 : 9) + belly * (Math.sin(u * 9 + f.t * 2 + l.r * 1.4) * f.scroll * 0.55 + l.v * Math.abs(f.scroll) * 0.9)
      out[2] = 0.2 + 0.12 * Math.sin(u * 5 - f.t + l.r * 6)
      out[3] = 0.9 + 0.4 * l.r
    },
  }
}

// ───────────── Chez vous : des enceintes autour du dossier ─────────────

const shelter = (): Scene => {
  let left = 0, top = 0, w = 0, h = 0, room = 0
  return {
    prepare(f, section) {
      const r = box(section, '[data-home]')
      left = r.left; top = r.top; w = r.width; h = r.height
      room = f.mobile ? 74 : 210
    },
    point(f, l, u, out) {
      const o = (f.mobile ? 9 : 16) + Math.pow(l.s, 1.7) * room + Math.sin(f.t * 0.7 - l.s * 7) * (2 + l.s * 5)
      const rad = 18 + o * 0.9
      const ww = w + o * 2, hh = h + o * 2
      const sx = ww - rad * 2, sy = hh - rad * 2, arc = rad * Math.PI / 2
      const dense = 3
      const bend = arc * dense
      const total = 2 * (sx + sy) + 4 * bend
      // Parcours du rectangle arrondi, dans le sens des aiguilles d'une montre.
      let p = ((u + 0.125) % 1) * total
      if (u >= 1) p = 0.125 * total
      let x = 0, y = 0
      const corner = (cx: number, cy: number, from: number) => {
        const a = from + p / dense / rad
        x = cx + Math.cos(a) * rad
        y = cy + Math.sin(a) * rad
      }
      if (p < sx) { x = rad + p; y = 0 }
      else if ((p -= sx) < bend) corner(ww - rad, rad, -Math.PI / 2)
      else if ((p -= bend) < sy) { x = ww; y = rad + p }
      else if ((p -= sy) < bend) corner(ww - rad, hh - rad, 0)
      else if ((p -= bend) < sx) { x = ww - rad - p; y = hh }
      else if ((p -= sx) < bend) corner(rad, hh - rad, Math.PI / 2)
      else if ((p -= bend) < sy) { x = 0; y = hh - rad - p }
      else { p -= sy; corner(rad, rad, Math.PI) }
      out[0] = left - o + x
      out[1] = top - o + y
      const sweep = Math.pow(0.5 + 0.5 * Math.cos((u - f.t * 0.05 - l.s * 0.25) * TAU), 6)
      out[2] = (0.5 - 0.42 * Math.pow(l.s, 0.6)) * (0.5 + sweep * 1.1)
      out[3] = 0.6 + sweep * 1.1 * (1 - l.s)
    },
  }
}

// ───────────── Clients : des faisceaux parallèles, jamais mêlés ─────────────

const clients = (): Scene => {
  let top = 0, height = 0
  let text: DOMRect | null = null
  return {
    prepare(_, section) {
      const r = section.getBoundingClientRect()
      top = r.top
      height = r.height
      text = box(section, '[data-quiet]')
    },
    point(f, l, u, out) {
      const x = f.w * (-0.04 + u * 1.08)
      const client = Math.floor(l.agent / 3)
      const inner = ((l.agent % 3) * f.perAgent + l.k) / (3 * f.perAgent - 1) - 0.5
      const turn = x * 0.0026 + f.t * 0.3 + client * 1.3
      const c = Math.cos(turn)
      out[0] = x
      out[1] = top + height * (0.14 + client * 0.235) + (x - f.w / 2) * -0.09
        + inner * (f.mobile ? 34 : 74) * c + Math.sin(x * 0.002 + client * 2) * 20
      const depth = (Math.sin(turn) * inner * 2 + 1) / 2
      const behind = text && x < text.right + 70 ? smooth(text.right + 70, text.right - 60, x) * smooth(text.top - 50, text.top + 20, out[1]!) * smooth(text.bottom + 50, text.bottom - 20, out[1]!) : 0
      out[2] = (0.07 + depth * 0.22) * (1 - 0.78 * behind)
      out[3] = 0.4 + depth * 0.7
    },
  }
}

// ───────────── Tarifs : une corde par business, le faisceau s'ouvre d'une offre à l'autre ─────────────

const offers = (): Scene => {
  interface Strip { left: number, right: number, top: number, height: number, count: number }
  let strips: Strip[] = []
  let stacked = false
  const heat = [0, 0, 0]
  /** Hauteur de la corde dans la bande d'une offre : les mêmes places que le dessin fixe de la page. */
  const level = (s: Strip, rank: number, spare: number, wave: number) => {
    const string = Math.min(s.count - 1, Math.floor(rank * s.count))
    const place = s.count === 1 ? 0.5 : 0.08 + 0.84 * string / (s.count - 1)
    const thick = s.count === 1 ? 5 : s.count < 10 ? 3 : 0.8
    return s.top + s.height * place + spare * thick * Math.cos(wave + string)
  }
  return {
    prepare(_, section) {
      strips = find(section, '[data-offer]').map((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, right: r.right, top: r.top, height: r.height, count: Number(el.dataset.offer) }
      })
      stacked = strips.length > 1 && strips[1]!.top > strips[0]!.top + 40
      heat.forEach((value, i) => { heat[i] = value + ((stage.offer === i ? 1 : 0) - value) * 0.08 })
    },
    point(f, l, u, out) {
      const x = f.w * (-0.04 + u * 1.08)
      const n = Math.round(l.s * (f.lines - 1))
      const wave = x * 0.011 + f.t * 0.8
      let y = 0
      let hot = 0
      let count = 1
      if (stacked) {
        // Offres empilées : 3 lignes, puis 8, puis le reste, pour que la dernière ait toutes ses cordes.
        const at = n < 3 ? 0 : n < 11 ? 1 : 2
        const [first, size] = [[0, 3], [3, 8], [11, f.lines - 11]][at] as [number, number]
        const strip = strips[at] ?? strips[0]!
        const rank = (n - first + 0.5) / size
        count = strip.count
        y = level(strip, rank, (rank * strip.count) % 1 * 2 - 1, wave)
        hot = heat[at]!
      }
      else {
        // Offre au-dessus de laquelle passe ce point ; près de la suivante, le faisceau s'ouvre vers elle.
        const rank = (n + 0.5) / f.lines
        let at = 0
        while (at < strips.length - 1 && x >= strips[at + 1]!.left + 8) at++
        const strip = strips[at]!
        const after = strips[at + 1]
        y = level(strip, rank, (rank * strip.count) % 1 * 2 - 1, wave)
        count = strip.count
        hot = heat[at]!
        const from = strip.right - (strip.right - strip.left) * 0.34
        if (after && x > from) {
          const open = smooth(from, after.left + 8, x)
          y = mix(y, level(after, rank, (rank * after.count) % 1 * 2 - 1, wave), open)
          count = mix(count, after.count, open)
          hot = mix(hot, heat[at + 1]!, open)
        }
      }
      const pulse = Math.exp(-Math.pow((x - (f.t * 190 + l.r * 60) % (f.w * 1.6)) / 110, 2))
      out[0] = x
      out[1] = y + Math.sin(x * 0.02 + f.t * 9 + l.r * 5) * hot * 1.8 + Math.sin(x * 0.0045 + f.t * 0.6) * 2
      out[2] = (stacked ? (count < 10 ? 0.55 : 0.36) : 0.2 + 0.1 * smooth(1, 25, count)) + pulse * 0.25 + hot * 0.3
      out[3] = Math.min(2, 0.8 + pulse * 0.7 + hot * 0.9)
    },
  }
}

// ───────────── Fin : les cordes écrivent le nom ─────────────

const wordmark = (): Scene => {
  const MW = 420, MH = 96
  let relief: Float32Array | null = null
  let left = 0, top = 0, w = 1, h = 1

  function build() {
    const c = document.createElement('canvas')
    c.width = MW
    c.height = MH
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return
    const family = getComputedStyle(document.body).fontFamily
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    if ('fontStretch' in g) (g as unknown as { fontStretch: string }).fontStretch = 'expanded'
    let size = 100
    g.font = `800 ${size}px ${family}`
    size *= (MW * 0.93) / g.measureText('operia').width
    g.font = `800 ${size}px ${family}`
    g.fillText('operia', MW / 2, MH * 0.7)
    const data = g.getImageData(0, 0, MW, MH).data
    let field = new Float32Array(MW * MH)
    for (let i = 0; i < field.length; i++) field[i] = data[i * 4 + 3]! / 255
    // Pentes adoucies : la corde monte sur la lettre au lieu de sauter.
    for (let pass = 0; pass < 2; pass++) {
      const next = new Float32Array(field.length)
      for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
        let sum = 0
        for (let k = -2; k <= 2; k++) sum += field[y * MW + clamp(x + k, 0, MW - 1)]!
        next[y * MW + x] = sum / 5
      }
      field = next
    }
    relief = field
  }

  return {
    prepare(_, section) {
      if (!relief && document.fonts.status === 'loaded') build()
      const r = box(section, '[data-wordmark]')
      left = r.left; top = r.top; w = r.width; h = r.height
    },
    point(f, l, u, out) {
      const x = f.w * (-0.02 + u * 1.04)
      const mx = (x - left) / w
      const my = l.s
      let height = 0
      if (relief && mx > 0 && mx < 1) {
        const gx = mx * (MW - 1)
        const i = Math.floor(gx)
        const row = Math.round(my * (MH - 1)) * MW
        height = mix(relief[row + i]!, relief[row + Math.min(i + 1, MW - 1)]!, gx - i)
      }
      out[0] = x
      out[1] = top + h * my - height * h * 0.085 + Math.sin(x * 0.008 + f.t * 0.9 + my * 5) * (2.2 - height * 1.4)
      out[2] = 0.17 + height * 0.83
      out[3] = 1.35 + height * 0.65
    },
  }
}

export const scenes: Record<string, () => Scene> = { hero, mission, gate, team, loop, waves, taut, shelter, clients, offers, wordmark }
