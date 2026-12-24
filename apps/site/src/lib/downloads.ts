// The desktop downloads getramu.dev offers. `/download/<id>` always means the newest stable release's file of that kind
// (a pre-release's until one has it), so the page links stay put while the files come from GitHub Releases, where each release's assets are uploaded.

export type DownloadId =
  | 'mac-arm64'
  | 'windows-x64'
  | 'mac-x64'
  | 'linux-x64-deb'
  | 'linux-x64-rpm'
  | 'linux-x64-appimage'
  | 'linux-arm64-deb'
  | 'linux-arm64-rpm'
  | 'linux-arm64-appimage'

export interface Download {
  id: DownloadId
  os: 'mac' | 'windows' | 'linux'
  /** The computer it is for, as the page names it. */
  label: string
  /** The kind of file, as the page names it. */
  kind: string
  /** The release asset's name, as `pnpm release:assets` writes it, for any version. */
  asset: RegExp
}

export const DOWNLOADS: Download[] = [
  {
    id: 'mac-arm64',
    os: 'mac',
    label: 'macOS · Apple silicon',
    kind: 'DMG',
    asset: /^darwin-arm64-Ramu-.+-arm64\.dmg$/,
  },
  { id: 'mac-x64', os: 'mac', label: 'macOS · Intel', kind: 'DMG', asset: /^darwin-x64-Ramu-.+-x64\.dmg$/ },
  // The setup program's name carries no version; it installs Squirrel's package, which then updates itself.
  { id: 'windows-x64', os: 'windows', label: 'Windows · x64', kind: 'Setup', asset: /^win32-x64-Ramu-Setup\.exe$/ },
  { id: 'linux-x64-deb', os: 'linux', label: 'Linux · x64', kind: '.deb', asset: /^linux-x64-ramu_.+_amd64\.deb$/ },
  { id: 'linux-x64-rpm', os: 'linux', label: 'Linux · x64', kind: '.rpm', asset: /^linux-x64-ramu-.+\.x86_64\.rpm$/ },
  {
    id: 'linux-x64-appimage',
    os: 'linux',
    label: 'Linux · x64',
    kind: 'AppImage',
    asset: /^linux-x64-Ramu-.+-x64\.AppImage$/,
  },
  {
    id: 'linux-arm64-deb',
    os: 'linux',
    label: 'Linux · arm64',
    kind: '.deb',
    asset: /^linux-arm64-ramu_.+_arm64\.deb$/,
  },
  {
    id: 'linux-arm64-rpm',
    os: 'linux',
    label: 'Linux · arm64',
    kind: '.rpm',
    asset: /^linux-arm64-ramu-.+\.arm64\.rpm$/,
  },
  {
    id: 'linux-arm64-appimage',
    os: 'linux',
    label: 'Linux · arm64',
    kind: 'AppImage',
    asset: /^linux-arm64-Ramu-.+-arm64\.AppImage$/,
  },
]

export const downloadPath = (id: DownloadId) => `/download/${id}`

export interface Release {
  tag_name: string
  html_url: string
  draft: boolean
  /** GitHub's flag, which release.yml sets on alphas only: betas and release candidates are known by their tag. */
  prerelease: boolean
  assets: { name: string; browser_download_url: string }[]
}

const isStable = (release: Release) => !release.prerelease && !release.tag_name.includes('-')

/** The published releases, stable ones first, each group newest first as GitHub lists them. */
function preferred(releases: Release[]): Release[] {
  const published = releases.filter((release) => !release.draft)
  return [...published.filter(isStable), ...published.filter((release) => !isStable(release))]
}

const assetIn = (release: Release, download: Download) =>
  release.assets.find((entry) => download.asset.test(entry.name))

/**
 * The file to send for `/download/<id>`: from the newest stable release that has it, else from the newest pre-release
 * that does. Null for an unknown id or when no release has the file.
 */
export function downloadUrl(id: string, releases: Release[]): string | null {
  const download = DOWNLOADS.find((entry) => entry.id === id)
  if (!download) return null
  for (const release of preferred(releases)) {
    const asset = assetIn(release, download)
    if (asset) return asset.browser_download_url
  }
  return null
}

/** The newest stable release, or the newest pre-release before there is one; null when nothing is published. */
export function latestRelease(releases: Release[]): { version: string; notesUrl: string } | null {
  const release = preferred(releases)[0]
  return release ? { version: release.tag_name.replace(/^v/, ''), notesUrl: release.html_url } : null
}

/** Whether these releases settle the version to name: a stable one is among them. */
export const hasStableRelease = (releases: Release[]) => releases.some((release) => !release.draft && isStable(release))

/** Whether these releases settle every download: each file is in some stable one among them. */
export const hasStableDownloads = (releases: Release[]) =>
  DOWNLOADS.every((download) =>
    releases.some((release) => !release.draft && isStable(release) && assetIn(release, download)),
  )

const RELEASES_API = 'https://api.github.com/repos/akalstack/ramu/releases'
const PAGE_SIZE = 30
const MAX_PAGES = 10

/**
 * GitHub's releases, newest first, read page by page until `enough` or the end, since a stable release can sit behind
 * any number of newer pre-releases. A failed page fails the whole read rather than passing off a partial list.
 */
export async function fetchReleases(
  get: (url: string) => Promise<Response>,
  enough: (releases: Release[]) => boolean,
): Promise<Release[]> {
  const releases: Release[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await get(`${RELEASES_API}?per_page=${PAGE_SIZE}&page=${page}`)
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    const list = (await response.json()) as Release[]
    releases.push(...list)
    if (list.length < PAGE_SIZE || enough(releases)) break
  }
  return releases
}

export interface Visitor {
  userAgent: string
  /** `navigator.userAgentData.platform`, where the browser offers it. */
  platform?: string
  /** `navigator.userAgentData` architecture hint: `arm` or `x86`, where the browser offers it. */
  architecture?: string
  /** `navigator.userAgentData.mobile`, where the browser offers it. */
  mobile?: boolean
}

export type Suggestion = { kind: 'download'; id: DownloadId } | { kind: 'phone' } | null

/**
 * The download to offer first. Safari reports every Mac as Intel, so a Mac without an architecture hint gets Apple
 * silicon, which current Macs are; Intel stays one link away. Linux gets the package its distribution installs, or
 * the AppImage, which runs on any.
 */
export function suggestDownload(visitor: Visitor): Suggestion {
  const agent = visitor.userAgent
  if (visitor.mobile || /iPhone|iPad|iPod|Android/i.test(agent)) return { kind: 'phone' }
  const platform = visitor.platform ?? ''
  // Windows on Arm runs the x64 build under emulation, so every Windows computer gets it.
  if (/Windows/i.test(platform) || /Windows NT/i.test(agent)) return { kind: 'download', id: 'windows-x64' }
  if (/mac/i.test(platform) || /Macintosh|Mac OS X/i.test(agent))
    return { kind: 'download', id: visitor.architecture === 'x86' ? 'mac-x64' : 'mac-arm64' }
  if (/Linux/i.test(platform) || /Linux|X11/i.test(agent)) {
    const arm = visitor.architecture === 'arm' || /aarch64|arm64|armv8/i.test(agent)
    const cpu = arm ? 'arm64' : 'x64'
    const format = /Ubuntu|Debian|Mint/i.test(agent)
      ? 'deb'
      : /Fedora|Red Hat|CentOS|openSUSE/i.test(agent)
        ? 'rpm'
        : 'appimage'
    return { kind: 'download', id: `linux-${cpu}-${format}` }
  }
  return null
}
