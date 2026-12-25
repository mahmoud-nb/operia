import { LOCALES, tl } from './i18n'

// La page que voit le client : un seul document, sans dépendance ni ressource externe, sans
// lien vers le reste d'Operia. Elle arrive vide ; son script lit le code placé après le
// « # » de l'adresse, puis demande les contenus du lien. Tous les textes reçus sont posés
// comme du texte (textContent), jamais comme du HTML.

const TEXTS = ['title', 'for', 'intro', 'introDone', 'expires', 'channel', 'target', 'email', 'version', 'accept', 'askChange', 'changeLabel', 'changePlaceholder', 'send', 'cancel', 'edit', 'approved', 'changes', 'progress', 'closed', 'todo', 'changed', 'asked', 'yourComment', 'empty', 'offline', 'retry', 'local'] as const

const texts = () => JSON.stringify(Object.fromEntries(LOCALES.map(lang => [lang, Object.fromEntries(TEXTS.map(key => [key, tl(lang, `reviews.page.${key}`)]))]))).replace(/</g, '\\u003c')

const CSS = `
:root { color-scheme: light dark; --bg: #f5f6f8; --card: #fff; --text: #16181d; --soft: #5c6370; --line: #dfe2e8; --accent: #3b4cca; --accent-text: #fff; --ok: #14713d; --ok-bg: #e4f5ea; --warn: #8a4b00; --warn-bg: #fdf0da; --read: #f8f9fb }
@media (prefers-color-scheme: dark) { :root { --bg: #101216; --card: #181b21; --text: #eceef2; --soft: #a3aab8; --line: #2c313b; --accent: #8c9bff; --accent-text: #10131c; --ok: #7ddba1; --ok-bg: #14301f; --warn: #f3c27a; --warn-bg: #35270f; --read: #12151a } }
* { box-sizing: border-box }
[hidden] { display: none !important }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Arabic", sans-serif; -webkit-text-size-adjust: 100% }
main { max-width: 46rem; margin: 0 auto; padding: 2.5rem 1rem 4rem }
header { margin-bottom: 1.75rem }
h1 { margin: .25rem 0 .5rem; font-size: 1.6rem; line-height: 1.25; letter-spacing: -.01em }
[dir=rtl] h1 { letter-spacing: 0 }
p { margin: 0 }
.sender { font-weight: 600 }
.soft { color: var(--soft); font-size: .9rem }
.intro { margin-bottom: 1.25rem }
.message { margin-top: 1rem; padding-inline-start: 1rem; border-inline-start: 3px solid var(--line); white-space: pre-wrap }
.notice { margin-bottom: 1.25rem; padding: .75rem 1rem; border-radius: .6rem; background: var(--warn-bg); color: var(--warn); font-size: .92rem }
.notice.ok { background: var(--ok-bg); color: var(--ok) }
article { margin-bottom: 1.25rem; padding: 1.25rem; background: var(--card); border: 1px solid var(--line); border-radius: .9rem }
article:focus { outline: none }
h2 { margin: 0; font-size: 1.1rem; line-height: 1.4; overflow-wrap: anywhere }
.meta { display: flex; flex-wrap: wrap; gap: .25rem .75rem; margin: .2rem 0 .9rem }
.content { padding: 1rem; background: var(--read); border: 1px solid var(--line); border-radius: .6rem; white-space: pre-wrap; overflow-wrap: anywhere }
.said { margin-top: .9rem; white-space: pre-wrap; overflow-wrap: anywhere }
.badge { display: inline-block; padding: .1rem .6rem; border-radius: 1rem; font-size: .85rem; font-weight: 600; background: var(--read); border: 1px solid var(--line) }
.badge.approved { background: var(--ok-bg); color: var(--ok); border-color: transparent }
.badge.changes, .badge.progress { background: var(--warn-bg); color: var(--warn); border-color: transparent }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; margin-top: 1rem }
button { min-height: 2.75rem; padding: .5rem 1.1rem; border: 1px solid var(--line); border-radius: .6rem; background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer }
button.main { background: var(--accent); border-color: var(--accent); color: var(--accent-text) }
button.link { min-height: 0; padding: .25rem; border: 0; color: var(--soft); font-weight: 500; text-decoration: underline }
button:disabled { opacity: .55; cursor: default }
button:focus-visible, textarea:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px }
label { display: block; margin: 1rem 0 .35rem; font-weight: 600; font-size: .92rem }
textarea { width: 100%; min-height: 6.5rem; padding: .7rem .8rem; border: 1px solid var(--soft); border-radius: .6rem; background: var(--card); color: inherit; font: inherit; resize: vertical }
.error { margin-top: .75rem; color: var(--warn); font-size: .92rem }
@media (max-width: 30rem) { main { padding-top: 1.5rem } .actions button:not(.link) { flex: 1 1 100% } }
`

const SCRIPT = `
(function () {
  'use strict'
  var TEXT = __TEXTS__
  var LOCAL = __LOCAL__
  var root = document.getElementById('root')
  var code = location.hash.slice(1)
  var wanted = (navigator.languages || [navigator.language || 'en']).map(function (l) { return String(l).slice(0, 2).toLowerCase() })
  var lang = wanted.filter(function (l) { return TEXT[l] })[0] || 'en'
  var view = null
  var drafts = {}
  var busy = false

  function say(key, params) {
    return TEXT[lang][key].replace(/\\{(\\w+)\\}/g, function (m, name) { return params && name in params ? String(params[name]) : m })
  }
  function el(tag, attrs, children) {
    var node = document.createElement(tag)
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key]
      if (key === 'text') node.textContent = value
      else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value)
      else if (typeof value === 'boolean') node[key] = value
      else node.setAttribute(key, value)
    })
    ;(children || []).forEach(function (child) { if (child) node.appendChild(child) })
    return node
  }
  function call(body) {
    return fetch('/review', { method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw { status: res.status, message: data.error }
          return data
        })
      })
      .catch(function (error) { throw error && error.message && error.status ? error : { status: 0, message: say('offline') } })
  }
  function show(nodes) {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    root.setAttribute('aria-busy', 'false')
    root.replaceChildren.apply(root, nodes)
  }
  function load() {
    return call({ code: code }).then(function (data) { view = data; lang = data.lang; render() }, function (error) {
      document.title = say('title')
      show([el('p', { class: 'notice', role: 'alert', text: error.message }), error.status ? null : el('button', { class: 'main', text: say('retry'), onclick: load })].filter(Boolean))
    })
  }
  function answer(item, value) {
    if (busy) return
    var draft = drafts[item.id] || {}
    busy = true
    render()
    call({ code: code, item: item.id, digest: item.digest, answer: value, comment: value === 'changes' ? draft.text || '' : '' }).then(function (data) {
      busy = false
      delete drafts[item.id]
      view = data
      render(item.id)
    }, function (error) {
      busy = false
      drafts[item.id] = { open: draft.open, text: draft.text, error: error.message }
      // Le contenu a changé ou a été traité entre-temps : on montre le nouvel état avec la raison.
      if (error.status === 409 || error.status === 404) call({ code: code }).then(function (data) { view = data; render(item.id) }, load)
      else render(item.id)
    })
  }
  function card(item) {
    var draft = drafts[item.id] || {}
    var answered = item.state === 'approved' || item.state === 'changes'
    var asking = item.open && (item.state === 'todo' || draft.edit)
    var field = 'comment-' + item.id
    var badge = answered ? say(item.state, { date: item.answered }) : say(item.state)
    return el('article', { id: 'item-' + item.id, tabindex: '-1', 'aria-labelledby': 'title-' + item.id }, [
      el('h2', { id: 'title-' + item.id, dir: 'auto', text: item.title }),
      el('div', { class: 'meta soft' }, [
        item.kind === 'email' ? el('span', { text: item.target ? say('target', { name: item.target }) : say('email') }) : item.channel ? el('span', { text: say('channel', { name: item.channel }) }) : null,
        item.version > 1 ? el('span', { text: say('version', { n: item.version }) }) : null,
        el('span', { class: 'badge ' + item.state, text: badge })
      ]),
      item.asked ? el('p', { class: 'said soft', dir: 'auto', text: say('asked', { text: item.asked }) }) : null,
      item.changed ? el('p', { class: 'notice', text: say('changed') }) : null,
      item.content ? el('div', { class: 'content', dir: 'auto', text: item.content }) : null,
      item.comment && item.state === 'changes' && !draft.edit ? el('p', { class: 'said', dir: 'auto', text: say('yourComment', { text: item.comment }) }) : null,
      draft.error ? el('p', { class: 'error', role: 'alert', text: draft.error }) : null,
      asking && draft.open ? el('form', { onsubmit: function (event) { event.preventDefault(); answer(item, 'changes') } }, [
        el('label', { for: field, text: say('changeLabel') }),
        (function () {
          var area = el('textarea', { id: field, dir: 'auto', maxlength: '2000', required: true, placeholder: say('changePlaceholder'), oninput: function () { draft.text = area.value } })
          area.value = draft.text || ''
          return area
        })(),
        el('div', { class: 'actions' }, [
          el('button', { class: 'main', type: 'submit', disabled: busy, text: say('send') }),
          el('button', { type: 'button', disabled: busy, text: say('cancel'), onclick: function () { drafts[item.id] = { text: draft.text, edit: draft.edit }; render(item.id) } })
        ])
      ]) : null,
      asking && !draft.open ? el('div', { class: 'actions' }, [
        el('button', { class: 'main', disabled: busy, 'aria-describedby': 'title-' + item.id, text: say('accept'), onclick: function () { answer(item, 'approved') } }),
        el('button', { disabled: busy, 'aria-describedby': 'title-' + item.id, text: say('askChange'), onclick: function () { drafts[item.id] = { open: true, edit: draft.edit, text: draft.text || item.comment || '' }; render(null, field) } })
      ]) : null,
      item.open && answered && !draft.edit ? el('div', { class: 'actions' }, [
        el('button', { class: 'link', disabled: busy, 'aria-describedby': 'title-' + item.id, text: say('edit'), onclick: function () { drafts[item.id] = { edit: true }; render(item.id) } })
      ]) : null
    ])
  }
  function render(focus, field) {
    var todo = view.items.filter(function (item) { return item.state === 'todo' }).length
    document.title = say('title') + (view.sender ? ' · ' + view.sender : '')
    show([
      LOCAL ? el('p', { class: 'notice', text: say('local', { name: view.recipient }) }) : null,
      el('header', {}, [
        view.sender ? el('p', { class: 'sender', dir: 'auto', text: view.sender }) : null,
        el('h1', { text: say('title') }),
        el('p', { class: 'soft', text: say('for', { name: view.recipient, business: view.business }) }),
        view.message ? el('p', { class: 'message', dir: 'auto', text: view.message }) : null
      ]),
      view.items.length
        ? el('p', { class: todo ? 'soft intro' : 'notice ok', role: 'status', text: todo ? say('intro') : say('introDone') })
        : el('p', { class: 'notice', text: say('empty') })
    ].concat(view.items.map(card), [el('p', { class: 'soft', text: say('expires', { date: view.expires }) })]).filter(Boolean))
    var target = document.getElementById(field || 'item-' + focus)
    if (target) target.focus()
  }
  // Un autre lien ouvert dans le même onglet ne change que la fin de l'adresse.
  window.addEventListener('hashchange', function () { code = location.hash.slice(1); drafts = {}; load() })
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && view && !busy && !Object.keys(drafts).length) call({ code: code }).then(function (data) { view = data; render() }, function () {})
  })
  load()
})()
`

export function reviewPage(nonce: string, local: boolean): string {
  const script = SCRIPT.replace('__TEXTS__', texts).replace('__LOCAL__', String(local))
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>…</title>
<link rel="icon" href="data:,">
<style nonce="${nonce}">${CSS}</style>
</head>
<body>
<main id="root" aria-busy="true"><noscript>${LOCALES.map(lang => `<p lang="${lang}"${lang === 'ar' ? ' dir="rtl"' : ''}>${tl(lang, 'reviews.page.noscript')}</p>`).join('')}</noscript></main>
<script nonce="${nonce}">${script}</script>
</body>
</html>
`
}
