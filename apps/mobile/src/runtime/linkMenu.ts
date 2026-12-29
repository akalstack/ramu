import { issueLinkOf, isWebLink, pullRequestLinkKey, pullRequestLinksFrom } from '@ramu/shared/browserLinks'

/** What this place in the app can do with a web link besides opening it in the phone's browser. */
export interface LinkPlaces {
  /** Ramu's own pull request page, which opens the service instead when the host does not list the pull request. */
  openPullRequest?: ((url: string) => void) | undefined
  /** Ramu's own issue page, which opens the tracker instead when no host has the issue. */
  openIssue?: ((url: string) => void) | undefined
  /** A tab in the thread's browser on the host. */
  openInRamuBrowser?: ((url: string) => void) | undefined
}

export interface LinkChoice {
  key: 'pull-request' | 'issue' | 'ramu-browser' | 'browser' | 'copy'
  /** In English; the menu translates it. */
  label: string
}

/** This phone's choice of where a tapped pull request link opens, kept with its other view choices. */
export const PULL_REQUEST_LINKS_DRAFT = 'pref-device:pullRequestLinks'

/** A tapped pull request link: Ramu's page unless the person chose the service. The long-press menu offers both. */
export function tapPullRequest(
  chosen: string | undefined,
  url: string,
  inRamu: (url: string) => void,
  external: (url: string) => void,
): void {
  if (pullRequestLinksFrom(chosen) === 'app') inRamu(url)
  else if (isWebLink(url)) external(url)
}

/** Where a tapped link goes: only a web address opens, a pull request or issue in Ramu when this place can show one. */
export function openWebLink(url: string, places: LinkPlaces, external: (url: string) => void): void {
  if (!isWebLink(url)) return
  if (places.openPullRequest && pullRequestLinkKey(url)) places.openPullRequest(url)
  else if (places.openIssue && issueLinkOf(url)) places.openIssue(url)
  else external(url)
}

/** What a long-pressed link offers; nothing for an address that is not a web one. */
export function linkChoices(url: string, places: LinkPlaces): LinkChoice[] {
  if (!isWebLink(url)) return []
  const pullRequest = !!places.openPullRequest && !!pullRequestLinkKey(url)
  const issue = !!places.openIssue && !!issueLinkOf(url)
  return [
    ...(pullRequest
      ? [{ key: 'pull-request', label: 'Open in Ramu' } as const]
      : issue
        ? [{ key: 'issue', label: 'Open in Ramu' } as const]
        : places.openInRamuBrowser
          ? [{ key: 'ramu-browser', label: 'Open in Ramu browser' } as const]
          : []),
    { key: 'browser', label: 'Open in browser' },
    { key: 'copy', label: 'Copy link' },
  ]
}

// One menu for every link on the phone: what asked for it hands over the address and the places it can open.
export type LinkMenuRequest = LinkPlaces & { url: string }

let current: LinkMenuRequest | null = null
const listeners = new Set<() => void>()
const show = (next: LinkMenuRequest | null) => {
  current = next
  for (const listener of listeners) listener()
}
export const openLinkMenu = (url: string, places: LinkPlaces = {}) => {
  if (isWebLink(url)) show({ ...places, url })
}
export const closeLinkMenu = () => show(null)
export const linkMenuRequest = () => current
export const subscribeLinkMenu = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
