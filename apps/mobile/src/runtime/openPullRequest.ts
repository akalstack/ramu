import type { useRouter } from 'expo-router'
import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { openLink } from './feedback'
import { pullRequestCopy } from './pullRequestCopy'
import { pullRequestPlace } from './pullRequestPlace'
import { showProgress } from './toast'
import type { Store } from './store'

/** How long a tapped link waits for the host's list before the service's own page opens instead. */
const LIST_WAIT_MS = 5000

/**
 * Opens a pull request by its link: Ramu's own view when the host lists it, as the Pull requests page opens it; the
 * service's page otherwise.
 */
export function openPullRequestLink(
  store: Pick<Store, 'invoke' | 'isOnline'>,
  router: Pick<ReturnType<typeof useRouter>, 'push'>,
  computerId: string,
  url: string,
  say: (text: string) => string,
): void {
  const kept = [false, true]
    .map((closed) =>
      pullRequestPlace(pullRequestCopy.read(computerId, 'forge.allPullRequests', closed, false), computerId, url),
    )
    .find(Boolean)
  if (kept) return router.push({ pathname: '/pull-request', params: kept })
  if (!pullRequestLinkKey(url) || !store.isOnline(computerId)) return void openLink(url)
  const listed = Promise.race([
    store.invoke(computerId, 'forge.allPullRequests', true, false),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No answer yet')), LIST_WAIT_MS)),
  ])
  void showProgress(say('Opening…'), listed).then(
    (repositories) => {
      const found = pullRequestPlace(repositories, computerId, url)
      if (found) router.push({ pathname: '/pull-request', params: found })
      else void openLink(url)
    },
    () => void openLink(url),
  )
}
