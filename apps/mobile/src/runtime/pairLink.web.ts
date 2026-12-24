// The pairing link the page was opened with, which public/start.js took out of the address bar.
declare global {
  interface Window {
    ramuPairLink?: string
  }
}

/** The link, once: a second reader gets null. */
export function takePairLink(): string | null {
  const link = window.ramuPairLink
  delete window.ramuPairLink
  return link ?? null
}

/** Called when another link is opened over the page. */
export function onPairLink(listener: () => void): () => void {
  window.addEventListener('ramu-pair-link', listener)
  return () => window.removeEventListener('ramu-pair-link', listener)
}
