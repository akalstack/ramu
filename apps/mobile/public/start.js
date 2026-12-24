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
  // A link opened over a page that already shows changes only what follows `#`, which loads nothing.
  addEventListener('popstate', (event) => {
    if (!take()) return
    event.stopImmediatePropagation()
    dispatchEvent(new Event('ramu-pair-link'))
  })
})()
