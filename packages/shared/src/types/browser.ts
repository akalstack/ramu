/** A layout size in CSS pixels; `mobile` lays the page out as a phone browser would, honouring its viewport meta tag. */
export interface BrowserViewport {
  width: number
  height: number
  mobile: boolean
}
/** Common sizes an agent checks a layout at, so it needs no device dimensions of its own. */
export const BROWSER_VIEWPORT_PRESETS = {
  phone: { width: 390, height: 844, mobile: true },
  'phone-landscape': { width: 844, height: 390, mobile: true },
  tablet: { width: 820, height: 1180, mobile: true },
  laptop: { width: 1280, height: 800, mobile: false },
  desktop: { width: 1920, height: 1080, mobile: false },
} as const satisfies Record<string, BrowserViewport>

/** A tab in the integrated browser, as the workspace shows it. */
export interface BrowserTabInfo {
  id: string
  hostId: string
  threadId: string
  runId: string | null
  profileId: string
  url: string
  title: string
  faviconUrl?: string
  /**
   * Who uses the page now. Control follows use: the agent takes a tab when it acts on one nobody is using and leaves it
   * a while after its last action, and a person takes a free tab by using it.
   */
  controller: 'human' | 'agent' | 'none'
  /** The tab is an agent run's, also while the run does something else and `controller` says nobody uses it. */
  agentTab?: true
  /** Nobody drives it and nothing is settling: the person can use it straight away, which makes it theirs. */
  free?: boolean
  generation: number
  /** Human input waits for an old agent action to settle after takeover. */
  inputReady: boolean
  paused: boolean
  /**
   * The person handed this tab back a moment ago and nobody uses it, so input of theirs that arrives late does not take
   * it. It is free again right after.
   */
  released?: boolean
  /** When the person at the computer showing the page last clicked it while it was not theirs to use. */
  blockedAt?: number
  /** Set aside while the host was low on memory; it loads its page again when used or shown. */
  resting?: boolean
  /** The page is laid out at the controlling phone's screen size; it returns to the default when control changes. */
  fitted?: boolean
  /** The host takes a person's drag on this tab. */
  canDrag?: boolean
  /** The size the agent laid the page out at, to check a phone or tablet layout. Ends when a person takes control. */
  viewport?: BrowserViewport
  /** Page zoom when not 100%. */
  zoom?: number
  /** A forced light or dark appearance; absent follows the system. */
  colorScheme?: 'light' | 'dark'
  /** Where the agent last acted on the page, while it is recent and the agent still has the tab. */
  pointer?: import('../agentPointer').AgentPointer
  /** What the agent does on the page right now. Never what it types. */
  doing?: import('../control/doing').AgentDoing
  crashed: boolean
  /** How many pages the tab has loaded: a viewer's message about a failed action is over once this changes. */
  loads?: number
  /** A person is picking an element in the page. */
  picking?: boolean
  /** An agent waits for the person to pick an element; what it asked them to pick. */
  pickRequest?: string
  /** Whether the device that asked is the one in control. Absent when the answer was not for a particular device. */
  controlledHere?: boolean
  /** The device that asked controls the tab, but its input is paused since it lost its connection for a moment. */
  pausedHere?: boolean
}

/** Non-secret metadata only. Website data stays in the owning desktop's Chromium partition. */
export interface BrowserProfileInfo {
  id: string
  name: string
  builtin: boolean
  temporary: boolean
  createdAt: number | null
  /** When sign-ins were last copied into it from another browser. */
  importedAt?: number
  /** How many websites' cookies an import copied into it and can take out again. */
  importedSites?: number
}
export interface BrowserProfileCatalog {
  profiles: BrowserProfileInfo[]
  error?: string
}
export interface BrowserImportSource {
  id: string
  name: string
  installed: boolean
  supported: boolean
  reason?: string
}

/** One browser profile on this computer that sessions could be copied from. Names only: no cookie or path is exposed. */
/**
 * The operating system refused Ramu access to a browser's data (on macOS, until Ramu has Full Disk Access). Reported as
 * this exact message, so the import can offer the setting instead of saying no profiles exist.
 */
export const BROWSER_DATA_BLOCKED =
  "This computer blocked Ramu from reading the browser's data. Allow Ramu in Full Disk Access, then check again."

export interface BrowserImportProfile {
  id: string
  name: string
}
/** A website with sign-in cookies in a source profile. Counts only; values never leave the privileged process. */
export interface BrowserImportDomain {
  domain: string
  cookies: number
}
export interface BrowserImportSkip {
  reason: string
  count: number
}
/** Far above any real browser profile: it only stops a request that makes no sense. */
export const MAX_IMPORT_WEBSITES = 10_000
/** About how many cookies Chromium keeps in one profile. Past it the browser drops the oldest ones by itself. */
export const PROFILE_COOKIES = 3_300
/** What was read from the source browser is gone, so an import has to start from its profile again. */
export const IMPORT_AGAIN = 'Choose the browser profile again.'
/** Chromium would make room by dropping the oldest cookies, signing the person out of websites they did not choose. */
export const IMPORT_TOO_MANY =
  'This profile cannot keep that many cookies. Choose fewer websites, or import into a new profile.'
/** What an import did. Counts, reasons and website names only. */
export interface BrowserImportResult {
  imported: number
  skipped: BrowserImportSkip[]
  failed: number
  /** Websites left as they were, because the profile had cookies for them and replacing was not chosen. */
  kept?: number
  /** Websites whose new cookies could not all be saved, so the profile's earlier ones were put back. */
  restored?: string[]
  /** Websites whose earlier cookies could not be put back either. */
  lost?: string[]
}
/** Where an import goes: a new profile by its name, or a saved profile and the websites whose cookies it replaces. */
export type BrowserImportTarget = string | { profileId: string; replace: string[] }
/** What a saved profile holds of the chosen websites, and how many cookies it would hold. Counts only. */
export interface BrowserImportCheck {
  /** Cookies in the profile now. */
  held: number
  /** Cookies the import adds for websites the profile has none for. */
  adds: number
  /** Chosen websites the profile already has cookies for, with how many it holds and how many would replace them. */
  taken: { domain: string; held: number; copies: number }[]
}
/** A website an import copied into a profile. The name and the date are all that is remembered. */
export interface BrowserImportedSite {
  domain: string
  at: number
}
/** An import that ran: into a new profile, hidden from agents until the person keeps it, or into a `saved` one. */
export interface BrowserImportStaged {
  profileId: string
  name: string
  result: BrowserImportResult
  saved?: true
}
