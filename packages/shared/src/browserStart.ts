import type { ClosedBrowserTab } from './closedBrowserTabs'
import type { BrowserImportSource, BrowserProfileInfo } from './types/browser'

/** A page listed under Recent on the browser's start page. */
export interface RecentPage {
  /** Without its query and fragment, which can carry a session or what was typed. */
  url: string
  title: string
  /** The site as a person names it, with a local server's port. */
  site: string
  profileId: string
  faviconUrl?: string
}

const SHOWN = 6

/** Words of a path or host that mean signing in, or coming back from it. */
const SIGN_IN =
  /^(log-?in|log-?on|log-?out|sign-?in|sign-?up|sign-?out|auth|oauth2?|openid|oidc|authorize|authorise|authenticate|callback|sso|saml2?|cas|sessions?|password|passwd|reset|recover|verify|verification|confirm|activate|invites?|invitations?|magic(-?link)?|mfa|2fa|otp|token|consent|accounts?|idp|identity)$/i
/** A long run of letters and digits together, or a UUID: possibly a one-time link rather than a name. */
const TOKEN = /(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{20,}|[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}/i

const signsIn = (part: string) => SIGN_IN.test(part.replaceAll('_', '-'))

/** The address Recent may show and open again, or null for one it must not. */
export function recentAddress(value: string): { url: string; site: string } | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (url.hostname.split('.').some(signsIn) || parts.some((part) => signsIn(part) || TOKEN.test(part))) return null
  return { url: `${url.origin}${url.pathname}`, site: url.host.replace(/^www\./, '') }
}

/**
 * The pages to offer under Recent, newest first and each once, from the tabs closed in a thread. Nothing from the
 * Temporary profile, and no address that is part of signing in.
 */
export function recentPages(closed: readonly ClosedBrowserTab[]): RecentPage[] {
  const pages = new Map<string, RecentPage>()
  for (const tab of [...closed].reverse()) {
    if (tab.profileId === 'temporary') continue
    const address = recentAddress(tab.url)
    if (!address || pages.has(address.url)) continue
    pages.set(address.url, {
      ...address,
      title: tab.title?.trim() || address.site,
      profileId: tab.profileId,
      ...(tab.faviconUrl ? { faviconUrl: tab.faviconUrl } : {}),
    })
  }
  return [...pages.values()].slice(0, SHOWN)
}

/** The installed browsers sign-ins can be copied from here; none for one that is only installed. */
export const importableBrowsers = (sources: readonly BrowserImportSource[]): BrowserImportSource[] =>
  sources.filter((source) => source.installed && source.supported)

/** Whether the start page offers to copy sign-ins: something to copy from, never done here, and not turned down. */
export const offersImport = (
  sources: readonly BrowserImportSource[],
  profiles: readonly Pick<BrowserProfileInfo, 'importedAt'>[],
  dismissed: boolean,
): boolean => !dismissed && importableBrowsers(sources).length > 0 && !profiles.some((profile) => profile.importedAt)
