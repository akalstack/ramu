import { useMemo } from 'react'
import { translate } from '@ramu/shared/i18n'
import { canMoveCommands } from '@ramu/shared/chat/workRow'
import { useLatestStore, useStoreValue } from './store'
import { showError } from './toast'
import type { Chat } from './types'

/**
 * "Run in background" for this thread's commands: the call to make, or undefined where it cannot work (another provider,
 * a turn that is over, a view-only phone, a host that is not answering). A refusal is said in the person's language.
 */
export function useMoveCommand(chat: Chat): ((toolUseId: string) => Promise<void>) | undefined {
  const { computerId, sessionId } = chat
  const latestStore = useLatestStore()
  const viewOnly = useStoreValue(
    (store) => store.computers.find((computer) => computer.id === computerId)?.access === 'viewer',
  )
  const online = useStoreValue((store) => store.isOnline(computerId))
  const movable =
    !!sessionId && canMoveCommands({ provider: chat.provider, running: chat.status === 'running', viewOnly, online })
  return useMemo(
    () =>
      movable
        ? (toolUseId: string) =>
            latestStore()
              .invoke(computerId, 'agent.backgroundTool', sessionId!, toolUseId)
              .then(() => {})
              .catch((error) => {
                const message = error instanceof Error ? error.message : String(error)
                showError(
                  translate(
                    latestStore().language,
                    message === 'Connection lost before the host answered'
                      ? 'The connection dropped before the host answered. It may have done this already, so check before trying again.'
                      : message,
                  ),
                  { again: true },
                )
              })
        : undefined,
    [movable, computerId, sessionId, latestStore],
  )
}
