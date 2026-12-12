import type { StatusKind } from '@ramu/shared/tokens'
import { WAITED_STATE_LABELS, type WaitedThreadState, type WaitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { font } from '../theme'
import { useSay } from '../i18n'
import { scoped, useLatestStore } from '../runtime/store'
import { SheetGroup, SheetOption } from './SheetOptions'
import { StatusGlyph } from './StatusGlyph'
import { Sheet, T } from './ui'
import { useOpenThread } from './paneContext'

/** A waited thread's mark in the list, in the one status language. */
const GLYPH: Record<WaitedThreadState, StatusKind> = {
  working: 'running',
  waiting: 'idle',
  'needs-you': 'needs-you',
  failed: 'failed',
  stopped: 'idle',
  finished: 'done',
}

/**
 * The threads a row's agent waits on, from a tap on its "2 threads working": each with where it stands, and a tap opens
 * it. The same list the desktop shows on hover.
 */
export function WaitedThreadsSheet({
  waits,
  computerId,
  open,
  onClose,
}: {
  waits: WaitedThreadsLine
  computerId: string
  open: boolean
  onClose: () => void
}) {
  const say = useSay()
  const store = useLatestStore()
  const openThread = useOpenThread()
  return (
    <Sheet open={open} onClose={onClose} title={say('Threads it waits on')}>
      <SheetGroup>
        {waits.threads.map((thread) => (
          <SheetOption
            key={thread.threadId}
            title={thread.title}
            trailing={
              <>
                <T
                  size={font.caption}
                  tone={thread.state === 'needs-you' ? 'need' : thread.state === 'failed' ? 'bad' : 'text2'}
                >
                  {say(WAITED_STATE_LABELS[thread.state])}
                </T>
                <StatusGlyph status={GLYPH[thread.state]} size={12} label={null} />
              </>
            }
            onPress={() => {
              onClose()
              const listed = store().chats.find(
                (chat) => chat.computerId === computerId && chat.taskId === thread.threadId,
              )
              openThread(listed?.id ?? scoped(computerId, thread.threadId))
            }}
          />
        ))}
      </SheetGroup>
    </Sheet>
  )
}
