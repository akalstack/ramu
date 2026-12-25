import { Alert } from 'react-native'
import type { RamuMethods } from '@ramu/shared/api'
import { repositoryRemovalReview, type RepositoryUse } from '@ramu/shared/workspace/repositoryRemoval'
import { lacksMethod } from '../runtime/renameDraft'

type Invoke = <M extends keyof RamuMethods>(
  computerId: string,
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<Awaited<ReturnType<RamuMethods[M]>>>

/** What still has a copy of the repository; a host too old to say refuses the removal itself when something does. */
export const readRepositoryUses = (invoke: Invoke, computerId: string, repoId: string): Promise<RepositoryUse[]> =>
  invoke(computerId, 'repos.removalReview', repoId).catch((error: unknown) => {
    if (lacksMethod(error)) return []
    throw error
  })

/** An alert has no room for a long list, so the rest is counted. Threads that need something come first. */
const SHOWN = 6

/**
 * Names the threads that have their own copy of a repository before it is disconnected, as the desktop does. Resolves
 * with the workspaces whose copies the person agreed to remove (none when nothing uses it), or null to leave it. While a
 * thread is working or holds unsaved work, it offers to open that thread or look again instead.
 */
export async function confirmDisconnect(
  read: () => Promise<RepositoryUse[]>,
  say: (text: string, values?: Record<string, string | number>) => string,
  repoName: string,
  openThread: (taskId: string) => void,
): Promise<string[] | null> {
  for (;;) {
    const uses = await read()
    if (!uses.length) return []
    const review = repositoryRemovalReview(uses, say)
    const rows = [...review.rows].sort((a, b) => Number(!!b.use.hold) - Number(!!a.use.hold))
    const first = rows.find((row) => row.use.hold && row.threadId)?.threadId
    const answer = await new Promise<'again' | 'go' | null>((resolve) =>
      Alert.alert(
        say('Disconnect “{0}” from this repository?', { 0: repoName }),
        [
          review.intro,
          ...rows.slice(0, SHOWN).map((row) => `• ${row.title}: ${row.reason}`),
          ...(rows.length > SHOWN ? [say('{0} more', { 0: rows.length - SHOWN })] : []),
          '',
          review.outcome,
        ].join('\n'),
        [
          { text: say('Cancel'), style: 'cancel', onPress: () => resolve(null) },
          ...(first
            ? [
                {
                  text: say('Open thread'),
                  onPress: () => {
                    openThread(first)
                    resolve(null)
                  },
                },
              ]
            : []),
          review.held
            ? { text: say('Check again'), onPress: () => resolve('again') }
            : { text: say('Disconnect'), style: 'destructive' as const, onPress: () => resolve('go') },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      ),
    )
    if (answer !== 'again') return answer && uses.map((use) => use.id)
  }
}
