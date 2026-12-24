/* global addEventListener, dispatchEvent, history, location, window */
// Runs before the rest of the page. A pairing link (`/pair#url=…`) can carry a code, so it is taken out of the address
// bar, and so out of the history, before the app reads the address. A browser never sends what follows `#` to a server.
// The page's policy allows no code made from text, which zod would otherwise try once and have reported.
globalThis.__zod_globalConfig = { jitless: true }
;(() => {
  const take = () => {
    if (!location.hash.startsWith('#url=')) return false
    window.ramuPairLink = location.href
    history.replaceState(null, '', location.pathname)
    return true
  }
  take()
  // A newer Ramu was published while this page was open, so a part it had not loaded yet is gone: load the new one. Once
  // a minute at most, and only when the server answers, so a lost connection never loses the page.
  addEventListener(
    'error',
    (event) => {
      if (event.target?.tagName !== 'SCRIPT' || Date.now() - Number(sessionStorage.ramuReloaded ?? 0) < 60_000) return
      fetch('/build.json', { cache: 'no-store' }).then(
        (answer) => {
          if (!answer.ok) return
          sessionStorage.ramuReloaded = Date.now()
          location.reload()
        },
        () => {},
      )
    },
    true,
  )
  // A link opened over a page that already shows changes only what follows `#`, which loads nothing.
  addEventListener('popstate', (event) => {
    if (!take()) return
    event.stopImmediatePropagation()
    dispatchEvent(new Event('ramu-pair-link'))
  })
})()
