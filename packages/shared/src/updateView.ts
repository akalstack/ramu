import type { AppUpdateStatus, RemoteUpdate } from './updates'

/**
 * What the one update row in About says and offers, from the update state. Every state reads as a sentence about Ramu
 * with at most one next step, so the person never has to piece it together from several rows. `title` and `detail`
 * are catalog keys with `values`, translated where they are shown.
 */
export interface AppUpdateView {
  tone: 'current' | 'busy' | 'offer' | 'ready' | 'problem'
  title: string
  detail: string
  values: Record<string, string | number>
  /** `installer` links to the release's file, `packages` to setting up the package repository that updates Ramu. */
  action: 'check' | 'download' | 'restart' | 'installer' | 'packages' | 'retry' | null
  /** When an up-to-date check ran; the row fills `{1}` with its age in the reader's language. */
  checkedAt?: number
}

export function appUpdateView(state: AppUpdateStatus): AppUpdateView {
  const current = state.currentVersion
  const next = state.release?.version ?? ''
  if (state.phase === 'error')
    return {
      tone: 'problem',
      title: state.release ? 'Ramu {0} could not be downloaded' : 'Could not check for updates',
      detail: updateErrorText(state.error),
      values: { 0: next },
      action: 'retry',
    }
  if (state.phase === 'checking')
    return {
      tone: 'busy',
      title: 'Checking for updates…',
      detail: 'You have Ramu {0}.',
      values: { 0: current },
      action: null,
    }
  // A build that cannot install updates itself says how this one updates instead of offering a download it cannot use.
  if (state.release && state.supported === false && state.phase !== 'downloading')
    return state.packageManager
      ? {
          tone: 'offer',
          title: 'Ramu {0} is available',
          detail: 'Your package manager installs it with your other updates. You have {1}.',
          values: { 0: next, 1: current },
          action: 'packages',
        }
      : {
          tone: 'offer',
          title: 'Ramu {0} is available',
          detail: 'This build installs by hand. You have {1}.',
          values: { 0: next, 1: current },
          action: 'installer',
        }
  if (state.release && state.phase === 'downloading')
    return {
      tone: 'busy',
      title: 'Downloading Ramu {0}…',
      detail: '{1} of {2} MB. Keep working; you choose when to restart.',
      values: {
        0: next,
        1: Math.round(state.downloadedBytes / 1_000_000),
        2: Math.max(1, Math.round(state.release.size / 1_000_000)),
      },
      action: null,
    }
  if (state.release && state.phase === 'ready')
    return {
      tone: 'ready',
      title: state.nativeReady ? 'Ramu {0} is ready to install' : 'Preparing Ramu {0}…',
      detail: 'Restarting takes a few seconds. Running threads resume after the restart.',
      values: { 0: next },
      action: state.nativeReady ? 'restart' : null,
    }
  if (state.release)
    return {
      tone: 'offer',
      title: 'Ramu {0} is available',
      detail: 'You have {1}.',
      values: { 0: next, 1: current },
      action: 'download',
    }
  return {
    tone: 'current',
    title: 'Ramu {0} is up to date',
    detail: state.checkedAt ? 'Checked {1}.' : 'Not checked yet.',
    values: { 0: current },
    action: 'check',
    ...(state.checkedAt ? { checkedAt: Date.parse(state.checkedAt) } : {}),
  }
}

/**
 * A failed check or download in words a person can act on, instead of the raw error. Returns a catalog key; anything
 * unrecognised keeps its own message without the "Error:" prefix, since it is still the most specific thing known.
 */
export function updateErrorText(raw: string | null): string {
  const text = (raw ?? '').replace(/^(?:[A-Za-z]*Error:\s*)+/, '').trim()
  if (
    /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network|socket hang up|getaddrinfo|\bterminated$/i.test(
      text,
    )
  )
    return 'GitHub could not be reached. Check your connection, then try again.'
  if (/rate limit|\b403\b|\b429\b/i.test(text)) return 'GitHub is limiting update checks for now. Try again in an hour.'
  if (/checksum|size did not match|size exceeded/i.test(text))
    return 'The download did not match the release, so it was thrown away. Try again.'
  if (/code signature/i.test(text))
    return 'The new version is not signed as this Ramu is, so it was not installed. The host keeps the version it runs.'
  if (/must be signed in at/i.test(text))
    return 'Nobody is signed in at that computer’s screen, so Ramu could not open there to install the update. Sign in there, then try again.'
  if (/ENOSPC|no space/i.test(text)) return 'There is not enough free disk space for the update.'
  return text || 'Something went wrong. Try again.'
}

/** How a host's update ended once its first answer said that it goes on (`followHostUpdate`), as a catalog key. */
export function followedUpdateText(
  end: { installed: boolean; message: string | null },
  host: string,
  version: string,
): { text: string; values: Record<string, string> } {
  if (end.installed) return { text: '{0} runs Ramu {1} now.', values: { 0: host, 1: version } }
  if (end.message) return { text: updateErrorText(end.message), values: {} }
  return { text: '{0} has not come back since the update started. Check Ramu there.', values: { 0: host } }
}

/**
 * How far a release download got, as a whole percent short of 100 until the release is checked and ready; null before
 * the host has said anything or when the release has no known size.
 */
export function downloadPercent(state: Pick<AppUpdateStatus, 'phase' | 'downloadedBytes' | 'release'>): number | null {
  const size = state.release?.size ?? 0
  if (state.phase !== 'downloading' || size <= 0) return null
  return Math.min(99, Math.floor((state.downloadedBytes / size) * 100))
}

/**
 * How to update a host that cannot be updated from another device, as a catalog key and its values; null when it can.
 * `host` is its name, and `version` the release to install there when one is known.
 */
export function remoteUpdateBlockText(
  update: RemoteUpdate | undefined,
  host: string,
  version: string | null,
): { text: string; values: Record<string, string> } | null {
  switch (update?.blocked) {
    case 'packageManager':
      return {
        text: '{0}’s package manager installs Ramu updates. Update Ramu there with your other updates.',
        values: { 0: host },
      }
    case 'manual':
      return {
        text: 'The Ramu app on {0} cannot install updates itself. Install the release from GitHub there.',
        values: { 0: host },
      }
    case 'npm':
      return {
        text: '{0} runs Ramu from npm. Run npm install --global --allow-scripts=node-pty,esbuild {1} there and restart it.',
        values: { 0: host, 1: `${update.npmPackage}@${version ?? 'latest'}` },
      }
    case 'closed':
      return {
        text: 'Ramu on {0} cannot install updates while its desktop app is closed. Open Ramu there, then try again.',
        values: { 0: host },
      }
    default:
      return null
  }
}
