import type { RepositoryBinding } from '@ramu/shared/types'
import { errorText } from '../lib/errors'

type Bindings = Record<string, RepositoryBinding[]>

/** What a host says of a thread or worktree that was removed. */
const GONE = /^Unknown (thread|isolated workspace)\b/

/**
 * Reads the checkouts of these contexts again. One the host no longer has is dropped, or every later refresh would ask
 * for it again; one that could not be read keeps what is shown. The host is asked rather than its lists compared,
 * since a thread made while they were read is in neither.
 */
export async function rereadBindings(
  contexts: readonly string[],
  read: (context: string) => Promise<RepositoryBinding[]>,
  update: (change: (current: Bindings) => Bindings) => void,
): Promise<void> {
  await Promise.all(
    contexts.map((context) =>
      read(context).then(
        (found) => update((current) => ({ ...current, [context]: found })),
        (error: unknown) => {
          if (!GONE.test(errorText(error))) return
          update((current) => {
            const { [context]: _gone, ...rest } = current
            return rest
          })
        },
      ),
    ),
  )
}
