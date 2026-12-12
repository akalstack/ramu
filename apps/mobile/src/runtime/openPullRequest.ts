import type { useRouter } from 'expo-router'
import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { openLink } from './feedback'
import { pullRequestCopy } from './pullRequestCopy'
import { pullRequestPlace } from './notificationList'
import type { Store } from './store'

/**
 * Opens a pull request by its link: Ramu's own view when the host lists it, as the Pull requests page opens it; the
 * service's page otherwise.
 */
export function openPullRequestLink(
  store: Pick<Store, 'invoke' | 'isOnline'>,
  router: Pick<ReturnType<typeof useRouter>, 'push'>,
  computerId: string,
  url: string,
): void {
  const kept = [false, true]
    .map((closed) =>
      pullRequestPlace(pullRequestCopy.read(computerId, 'forge.allPullRequests', closed, false), computerId, url),
    )
    .find(Boolean)
  if (kept) return router.push({ pathname: '/pull-request', params: kept })
  if (!pullRequestLinkKey(url) || !store.isOnline(computerId)) return void openLink(url)
  void store.invoke(computerId, 'forge.allPullRequests', true, false).then(
    (repositories) => {
      const found = pullRequestPlace(repositories, computerId, url)
      if (found) router.push({ pathname: '/pull-request', params: found })
      else void openLink(url)
    },
    () => void openLink(url),
  )
}
