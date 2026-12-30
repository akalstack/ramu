// The release this build of the site describes: the newest published one, for the version the home page names and for
// every link into the guide, so the site never leads to a feature nobody can install yet.
import { fetchReleases, hasStableRelease, latestRelease } from './downloads'
import { documentAt } from './guide'

const token = process.env.GITHUB_TOKEN

const latest = await fetchReleases(
  (url) =>
    fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'getramu.dev',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }),
  hasStableRelease,
).then(latestRelease)
// A build that cannot tell stops, as it does without the plugin index, and the site that is live stays.
if (!latest) throw new Error('GitHub lists no published release of Ramu.')

export const RELEASE = latest
export const GUIDE = documentAt(RELEASE.version, 'docs/guide')
export const ALL_GUIDES = documentAt(RELEASE.version, 'docs/README.md#guide')
export const MOBILE_SETUP = documentAt(RELEASE.version, 'apps/mobile/README.md')
