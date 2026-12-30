import { translate, type TranslationValues } from '@ramu/shared/i18n'
import { confirmDone } from './confirmDone'
import { confirmArchive, doneWords, threadsWithCalls } from './threadRoutines'
import { deleteRoutineLines, readAllThreadRoutines } from '@ramu/shared/chat/threadRoutines'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { readRemovalCommands } from '@ramu/shared/chat/taskRemoval'
import { useRef } from 'react'
import { Alert } from 'react-native'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import { donePlan, threadSelection } from '../runtime/threadSelection'
import type { Chat } from '../runtime/types'

type Store = ReturnType<typeof useStore>

/**
 * Changes every thread's row at once and confirms each with its host. A thread a host refuses goes back, and the first
 * refusal is shown. Resolves with the threads the hosts changed.
 */
async function each(
  store: Store,
  chats: readonly Chat[],
  patch: ThreadPatch,
  kind: string,
  call: (chat: Chat) => Promise<unknown>,
): Promise<Chat[]> {
  const results = await Promise.allSettled(
    chats.map((chat) => store.changeChat(chat.id, patch, () => call(chat), `${chat.id}:${kind}`)),
  )
  const refused = results.find((result) => result.status === 'rejected')
  if (refused && !(refused.reason instanceof ActionCancelled))
    showError(refused.reason instanceof Error ? refused.reason.message : String(refused.reason))
  return chats.filter((_, index) => results[index]!.status === 'fulfilled')
}

/**
 * Mark done, archive and delete for the threads picked on the Threads tab. Done and archive can be undone from the
 * toast; delete asks once, and keeps any thread with a background command for its own review so nothing running is lost.
 */
export function useBulkThreadActions() {
  const store = useStore()
  const latest = useRef(store)
  latest.current = store
  const say = (text: string, values?: TranslationValues) => translate(store.language, text, values)
  const writable = (chat: Chat) =>
    latest.current.isOnline(chat.computerId) &&
    latest.current.computers.find((host) => host.id === chat.computerId)?.access !== 'viewer'
  const undo = (message: string, chats: Chat[], kind: 'done' | 'archive', call: (chat: Chat) => Promise<unknown>) =>
    showToast(message, {
      label: 'undo',
      run: () => void each(latest.current, chats, kind === 'done' ? { doneAt: null } : { status: 'idle' }, kind, call),
    })
  return {
    /** Whether the picked threads can be changed from here: every host online and not view-only. */
    writable: (chats: readonly Chat[]) => chats.length > 0 && chats.every(writable),
    async markDone(chats: readonly Chat[]) {
      const { done, targets } = donePlan(chats.filter(writable))
      // The rows move at once; marking done asks first when it would stop running work, and keeping it running puts
      // them back. The question waits until every row has moved.
      const finish = done ? Promise.resolve().then(() => confirmDone(latest.current.invoke, say, targets)) : null
      const changed = await each(
        latest.current,
        targets,
        { doneAt: done ? Date.now() : null },
        'done',
        async (chat) => {
          const args: [string, boolean, boolean?] | undefined = finish
            ? (await finish)?.(chat.taskId)
            : [chat.taskId, false]
          if (!args) throw new ActionCancelled()
          await latest.current.invoke(chat.computerId, 'tasks.done', ...args)
        },
      )
      if (changed.length) threadSelection.clear()
      if (done && changed.length)
        undo(await doneWords(() => latest.current, changed), changed, 'done', (chat) =>
          latest.current.invoke(chat.computerId, 'tasks.done', chat.taskId, false),
        )
    },
    async archive(chats: readonly Chat[]) {
      const targets = chats.filter((chat) => writable(chat) && chat.status !== 'archived')
      // One question for all of them, once every row has moved; keeping them puts the rows back.
      const asked = Promise.resolve().then(() => confirmArchive(() => latest.current, targets))
      const changed = await each(latest.current, targets, { status: 'archived' }, 'archive', async (chat) => {
        const archiving = await asked
        if (!archiving) throw new ActionCancelled()
        await archiving.archive(chat)
      })
      if (changed.length) threadSelection.clear()
      if (changed.length)
        undo(
          changed.length === 1 ? say('Archived') : say('Archived {0} threads', { 0: changed.length }),
          changed,
          'archive',
          async (chat) => (await asked)!.undo(chat),
        )
    },
    async remove(chats: readonly Chat[]) {
      const targets = chats.filter(writable)
      if (!targets.length) return
      let plain: Chat[]
      let routineLines: string[]
      try {
        const commands = await Promise.all(
          targets.map((chat) =>
            readRemovalCommands(
              (method, taskId) => latest.current.invoke(chat.computerId, method, taskId),
              chat.taskId,
            ),
          ),
        )
        plain = targets.filter((_, index) => !commands[index]!.length)
        routineLines = deleteRoutineLines(
          await readAllThreadRoutines(threadsWithCalls(() => latest.current, plain)),
          say,
        )
      } catch (error) {
        Alert.alert(say('Could not update thread'), error instanceof Error ? error.message : String(error))
        return
      }
      const kept = targets.length - plain.length
      const message = [
        say('This removes the threads from their hosts. Files in their checkouts and worktrees stay.'),
        ...(kept
          ? [
              say('{0} with background commands are kept. Delete those one at a time to review their commands.', {
                0: kept,
              }),
            ]
          : []),
        ...routineLines,
      ].join('\n\n')
      if (!plain.length) {
        Alert.alert(say('Nothing to delete here'), message)
        return
      }
      Alert.alert(say('Delete {0} threads?', { 0: plain.length }), message, [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Delete'),
          style: 'destructive',
          onPress: () => {
            threadSelection.clear()
            void each(latest.current, plain, { removed: true }, 'delete', (chat) =>
              latest.current.invoke(chat.computerId, 'tasks.delete', chat.taskId, false).catch((error: unknown) => {
                throw new Error(say(error instanceof Error ? error.message : String(error)))
              }),
            )
          },
        },
      ])
    },
  }
}
