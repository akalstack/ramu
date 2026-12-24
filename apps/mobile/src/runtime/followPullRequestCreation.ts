import { plainErrorText } from './plainError'
import type { useStore } from './store'
import { showError } from './toast'

/** How long the phone that asked listens for what came of it; the thread shows it for longer. */
const FOLLOW_MS = 10 * 60_000

/** Says why it failed, wherever the person is in the app by then. Success says nothing: the thread shows it. */
export function followCreation(
  store: Pick<ReturnType<typeof useStore>, 'invoke' | 'subscribe'>,
  computerId: string,
  id: string,
  say: (text: string, values?: Record<string, string>) => string,
): void {
  const stop = () => {
    clearTimeout(timer)
    off()
  }
  let stopped = false
  const read = () =>
    void store.invoke(computerId, 'forge.pullRequestCreations').then(
      (creations) => {
        const found = creations.find((entry) => entry.id === id)
        if (stopped || !found || found.state === 'running' || (found.state === 'done' && !found.setupError)) return
        stopped = true
        stop()
        showError(
          found.state === 'failed'
            ? `${say('Pull request not created')}: ${plainErrorText(found.error ?? '', say)}`
            : say('The pull request is open, but: {0}', { 0: found.setupError! }),
          { again: true },
        )
      },
      () => {},
    )
  const off = store.subscribe(computerId, (...[channel]) => {
    if (channel === 'pullRequestCreations:changed' || channel === 'background:connection') read()
  })
  const timer = setTimeout(stop, FOLLOW_MS)
  read()
}
