import { useState } from 'react'
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import type { Attachment, MessageOrigin } from '@ramu/shared/types'
import { messageSender } from '@ramu/shared/chat/messageSender'
import { Button } from '@/components/desktop-button'
import { CircleAlert } from '@/icons'
import { AgentControls } from '../../../chat/AgentControls'
import { ChatStatus } from '../../../chat/ChatMotion'
import { Composer } from '../../../composer/Composer'
import { ComposerStack } from '../../../composer/ComposerStack'
import { t as translate, useLanguage } from '../../../i18n'
import type { StartingThread } from '../../../workspace/startingThreads'
import { nextTurnDate } from '../lib/derive'
import { composerInset } from '../lib/composerInset'
import {
  COMPOSER_DOCK_CLASS,
  LIVE_ITEM_CLASS,
  ROW_FOOT_CLASS,
  TRANSCRIPT_COLUMN_CLASS,
  TRANSCRIPT_VIEWPORT_CLASS,
  TURN_CLASS,
} from '../styles'
import { useUploadStep } from '../../../composer/uploads'
import { waitingSendNote } from '../lib/messages'
import { SentMessage, type WaitingSend } from './PendingSubmission'
import { UserEntry } from './UserEntry'
import { TurnDate } from './TranscriptTurn'

/**
 * A new thread's first message before the host has it, laid out as the turn it becomes (day label included), so it
 * stays put from the send through the thread opening to the host's copy replacing it.
 */
export function OpeningTurn({
  text,
  from,
  attachments,
  sentAt,
  now,
  start = false,
  waiting,
  openEnd = true,
}: {
  text: string
  /** The thread whose agent wrote it, or Ramu: drawn as the incoming message the transcript shows. */
  from?: MessageOrigin
  attachments: Attachment[]
  sentAt: number
  now: number
  /** Begins the sent message's rise; the copies that take its place later carry it on. */
  start?: boolean
  waiting?: WaitingSend | null
  /** The status line is right under it. */
  openEnd?: boolean
}) {
  const date = nextTurnDate([], sentAt)
  return (
    <div className={TURN_CLASS} data-open-end={openEnd ? '' : undefined}>
      {date !== undefined && <TurnDate at={date} now={now} />}
      {from && (from.kind === 'ramu' || messageSender(from).kind !== 'person') ? (
        <UserEntry event={{ kind: 'user', text, from, at: sentAt }} latest />
      ) : (
        <SentMessage text={text} attachments={attachments} at={sentAt} start={start} waiting={waiting} />
      )}
    </div>
  )
}

/** The conversation of a thread still being started, drawn in the thread view's own transcript frame. */
export function StartingTranscript({ thread, start = false }: { thread: StartingThread; start?: boolean }) {
  useLanguage()
  const [now] = useState(Date.now)
  const step = useUploadStep(thread.attachments)
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <div className="transcript-frame relative flex-1 min-h-0 min-w-0 flex [container:transcript-frame_/_inline-size] flex-col">
        <MessageScroller className="transcript min-h-0 min-w-0 flex-1">
          <MessageScrollerViewport
            aria-label={translate('Conversation')}
            className={`${TRANSCRIPT_VIEWPORT_CLASS} pt-4 pb-[calc(var(--composer-inset,0px)+16px)]`}
          >
            <MessageScrollerContent className={`${TRANSCRIPT_COLUMN_CLASS} gap-0`}>
              <MessageScrollerItem messageId="opening" className={`${LIVE_ITEM_CLASS} ${ROW_FOOT_CLASS}`}>
                <OpeningTurn
                  text={thread.text}
                  from={thread.from}
                  attachments={thread.attachments}
                  sentAt={thread.sentAt}
                  now={now}
                  start={start}
                  waiting={
                    step && {
                      note: waitingSendNote(step),
                      onEdit: thread.back?.edit,
                      onCancel: thread.back?.cancel,
                    }
                  }
                />
              </MessageScrollerItem>
              {!step && <ChatStatus label={thread.status} enter={start} />}
            </MessageScrollerContent>
          </MessageScrollerViewport>
        </MessageScroller>
      </div>
    </MessageScrollerProvider>
  )
}

/**
 * A thread New thread just created, while setup and the agent start: the thread view's header, transcript and message box,
 * each where the thread will draw it, so opening the thread changes nothing on screen.
 */
export function StartingThreadView({
  thread,
  failure,
}: {
  thread: StartingThread
  /** The host could not start it: why, and trying again. The first message stays until it starts. */
  failure?: { reason: string; retrying: boolean; onRetry: () => void }
}) {
  useLanguage()
  return (
    <div className="relative flex flex-col flex-1 min-h-0 min-w-0">
      <StartingTranscript thread={thread} />
      <div ref={composerInset} className={COMPOSER_DOCK_CLASS}>
        {failure && (
          <div role="alert" className={`${TRANSCRIPT_COLUMN_CLASS} flex items-start gap-2 pb-3 text-control`}>
            <CircleAlert size={14} className="mt-0.5 flex-none text-destructive" />
            <span className="min-w-0 flex-1 break-words text-destructive">{failure.reason}</span>
            <Button size="sm" variant="secondary" disabled={failure.retrying} onClick={failure.onRetry}>
              {failure.retrying ? translate('Retrying…') : translate('Try again')}
            </Button>
          </div>
        )}
        <ComposerStack>
          <Composer
            value=""
            onChange={() => {}}
            onSubmit={() => {}}
            disabled
            controls={<AgentControls settings={thread.settings} onChange={() => {}} disabled />}
            placeholder={translate('Reply to the agent')}
            submitLabel="Send"
          />
        </ComposerStack>
      </div>
    </div>
  )
}
