import type { useRouter } from 'expo-router'
import { issueLinkOf } from '@ramu/shared/browserLinks'
import { openLink } from './feedback'
import { findIssue, keptIssue, mayHaveIssue } from './issues'
import { showProgress } from './toast'
import type { Store } from './store'

/** How long a tapped link waits for the hosts before the tracker's own page opens instead. */
const FIND_WAIT_MS = 5000

export const issueRoute = (url: string) => ({ pathname: '/issue' as const, params: { url } })

/** Opens an issue by its link: Ramu's own page when a host has the issue, its tracker's page otherwise. */
export function openIssueLink(
  store: Pick<Store, 'invoke' | 'isOnline' | 'computers'>,
  router: Pick<ReturnType<typeof useRouter>, 'push'>,
  url: string,
  say: (text: string) => string,
): void {
  const hosts = store.computers.map((computer) => computer.id)
  const kept = keptIssue(hosts, url)
  if (kept) return router.push(issueRoute(kept.issue.url))
  const asked = hosts.filter((host) => store.isOnline(host) && mayHaveIssue(host, url))
  if (!issueLinkOf(url) || !asked.length) return void openLink(url)
  const found = Promise.race([
    findIssue(store, asked, url),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No answer yet')), FIND_WAIT_MS)),
  ])
  void showProgress(say('Opening…'), found).then(
    (row) => (row ? router.push(issueRoute(row.issue.url)) : void openLink(url)),
    () => void openLink(url),
  )
}
