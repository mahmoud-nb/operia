// Comportements communs à toutes les pages : thème, barre du haut, copie, recherche,
// révélation au défilement et halo des cartes (effets Lumen `reveal` et `spotlight`).

const root = document.documentElement
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ───────────── Thème ─────────────

document.querySelectorAll('[data-theme-toggle]').forEach(button => button.addEventListener('click', () => {
  const theme = root.dataset.theme === 'light' ? 'dark' : 'light'
  root.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f3f5fb' : '#07090f')
  try {
    localStorage.setItem('operia-site.theme', theme)
  }
  catch { /* stockage indisponible */ }
}))

// ───────────── Barre du haut et menu ─────────────

const topbar = document.querySelector('[data-topbar]')
const onScroll = () => topbar?.classList.toggle('is-scrolled', window.scrollY > 12)
window.addEventListener('scroll', onScroll, { passive: true })
onScroll()

const menu = document.getElementById('menu')
menu?.querySelectorAll('[data-menu-link]').forEach(link => link.addEventListener('click', () => menu.hidePopover()))
menu?.addEventListener('toggle', event => root.style.setProperty('overflow', (event as ToggleEvent).newState === 'open' ? 'hidden' : ''))

// ───────────── Copier ─────────────

document.addEventListener('click', async (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-copy]')
  if (!button) return
  try {
    await navigator.clipboard.writeText(button.dataset.copy!)
  }
  catch {
    return
  }
  button.classList.add('is-copied')
  setTimeout(() => button.classList.remove('is-copied'), 1800)
})

// ───────────── Révélation ─────────────

if (!reduced && 'IntersectionObserver' in window) {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('is-in')
      seen.unobserve(entry.target)
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' })
  for (const el of document.querySelectorAll<HTMLElement>('[data-reveal]')) {
    const targets = el.dataset.reveal === 'stagger' ? [...el.children] as HTMLElement[] : [el]
    targets.forEach((target, i) => {
      // Ce qui est déjà à l'écran ne clignote pas.
      if (target.getBoundingClientRect().top < window.innerHeight * 0.9 && window.scrollY === 0) return
      target.style.setProperty('--d', `${i * 80}ms`)
      target.classList.add('reveal')
      seen.observe(target)
    })
  }
}

// ───────────── Halo sous le pointeur ─────────────

const spots = document.querySelectorAll<HTMLElement>('.spot')
if (spots.length && !reduced) {
  let asked = 0
  let x = 0
  let y = 0
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return
    x = event.clientX
    y = event.clientY
    asked ||= requestAnimationFrame(() => {
      asked = 0
      for (const el of spots) {
        const box = el.getBoundingClientRect()
        if (y < box.top - 300 || y > box.bottom + 300) continue
        el.style.setProperty('--mx', `${x - box.left}px`)
        el.style.setProperty('--my', `${y - box.top}px`)
      }
    })
  }, { passive: true })
}

// ───────────── Recherche ─────────────

interface Passage { u: string, p: string, h: string, t: string }
const dialog = document.querySelector<HTMLDialogElement>('[data-search]')
if (dialog) {
  const input = dialog.querySelector('input')!
  const list = dialog.querySelector('ul')!
  const empty = dialog.querySelector<HTMLElement>('[data-search-empty]')!
  const initial = list.innerHTML
  let passages: Passage[] | null = null
  let index = 0

  const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[’]/g, '\'').toLowerCase()
  const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

  const options = () => [...list.querySelectorAll<HTMLElement>('[role=option]')]
  function select(next: number) {
    const all = options()
    if (!all.length) return
    index = (next + all.length) % all.length
    all.forEach((li, i) => li.setAttribute('aria-selected', String(i === index)))
    input.setAttribute('aria-activedescendant', all[index]!.id)
    all[index]!.scrollIntoView({ block: 'nearest' })
  }

  /** Extrait autour du premier mot trouvé, mots cherchés mis en valeur. */
  function excerpt(text: string, words: string[]) {
    const folded = fold(text)
    const at = Math.max(0, Math.min(...words.map(w => folded.indexOf(w)).filter(i => i >= 0), text.length) - 40)
    const start = at >= text.length ? 0 : at ? text.indexOf(' ', at) + 1 : 0
    let html = escape(text.slice(start, start + 130))
    for (const word of words.filter(w => w.length > 1)) {
      const i = fold(html).indexOf(word)
      if (i >= 0 && !/<[^>]*$/.test(html.slice(0, i))) html = `${html.slice(0, i)}<mark>${html.slice(i, i + word.length)}</mark>${html.slice(i + word.length)}`
    }
    return `${start ? '…' : ''}${html}${text.length > start + 130 ? '…' : ''}`
  }

  function search() {
    const words = fold(input.value).split(/\s+/).filter(Boolean)
    if (!words.length || !passages) {
      list.innerHTML = initial
      empty.hidden = true
      return select(0)
    }
    const found = passages
      .map((p) => {
        const h = fold(p.h)
        const t = fold(p.t)
        const page = fold(p.p)
        let score = 0
        for (const word of words) {
          const s = (h.startsWith(word) ? 9 : h.includes(word) ? 6 : 0) + (page.includes(word) ? 2 : 0) + (t.includes(word) ? 1 + Math.min(2, t.split(word).length / 4) : 0)
          if (!s) return { p, score: 0 }
          score += s
        }
        return { p, score }
      })
      .filter(r => r.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, 9)
    list.innerHTML = found.map(({ p }, i) => `<li role="option" id="r-${i}" aria-selected="false"><a href="${escape(p.u)}" tabindex="-1"><strong>${escape(p.h)}</strong><span>${p.h === p.p ? '' : `${escape(p.p)} · `}${excerpt(p.t, words)}</span></a></li>`).join('')
    empty.hidden = found.length > 0
    select(0)
  }

  async function open() {
    if (dialog!.open) return
    dialog!.showModal()
    input.select()
    search()
    if (!passages) {
      passages = await fetch(dialog!.dataset.search!).then(r => r.json()).catch(() => null)
      search()
    }
  }

  document.querySelectorAll('[data-search-open]').forEach(b => b.addEventListener('click', open))
  dialog.querySelector('[data-search-close]')!.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || (event.target as Element).closest('a')) dialog.close()
  })
  input.addEventListener('input', search)
  list.addEventListener('pointermove', (event) => {
    const li = (event.target as Element).closest<HTMLElement>('[role=option]')
    const at = li ? options().indexOf(li) : -1
    if (at >= 0 && at !== index) select(at)
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      select(index + (event.key === 'ArrowDown' ? 1 : -1))
    }
    else if (event.key === 'Enter') {
      event.preventDefault()
      options()[index]?.querySelector('a')?.click()
    }
  })
  window.addEventListener('keydown', (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element).tagName)
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      if (dialog.open) dialog.close()
      else void open()
    }
    else if (event.key === '/' && !typing) {
      event.preventDefault()
      void open()
    }
  })
}
