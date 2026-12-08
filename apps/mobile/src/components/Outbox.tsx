import { VIEW_ONLY_WRITE_NOTICE } from '../runtime/viewerAccess'
import { useState } from 'react'
import type { Attachment } from '@ramu/shared/types'
import { useSay, useT } from '../i18n'
import { WorktreeBaseReview } from './WorktreeBaseReview'
import { ActionSheetIOS, Alert, Platform, Pressable, View } from 'react-native'
import { Clock, CornerDownRight, ListPlus } from '../icons'
import { font, useTheme } from '../theme'
import { useStore, type OutboxItem } from '../runtime/store'
import { T, tap } from './ui'
import { MessageActions, MessageFooter, UserBubble } from './Transcript'
import { visibleText } from '../runtime/transcript'

/** Asks how to cancel an outbox item: edit opens it in the message box where it stays in its place, delete drops it. */
export function confirmCancel(
  item: OutboxItem,
  onEdit: ((item: OutboxItem) => void) | undefined,
  cancel: ((id: string) => string | undefined) | undefined,
  say: (text: string) => string,
  resend?: (id: string) => void,
) {
  const first = item.kind === 'chat'
  const title = first ? say('Cancel this new thread?') : say('Cancel this message?')
  const message =
    item.state === 'uncertain'
      ? say(
          'Delivery is uncertain. Check the host conversation before sending again. Removing this entry does not undo an action the host already received.',
        )
      : item.state === 'refused'
        ? say('The host did not take it, so nothing was sent. Removing it discards the text.')
        : first
          ? say("It hasn't reached the host yet, so the thread is discarded.")
          : say("It hasn't been sent yet.")
  const remove = () => cancel?.(item.id)
  const edit = () => onEdit?.(item)
  const actions = [
    ...(resend && !first && (item.state === 'uncertain' || item.state === 'refused')
      ? [{ label: say('Send again'), run: () => resend(item.id) }]
      : []),
    ...(onEdit && !first ? [{ label: say('Edit message'), run: edit }] : []),
    { label: say('Delete'), run: remove },
  ]
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...actions.map((action) => action.label), say('Keep')],
        destructiveButtonIndex: actions.length - 1,
        cancelButtonIndex: actions.length,
      },
      (i) => actions[i]?.run(),
    )
  } else {
    Alert.alert(title, message, [
      { text: say('Keep'), style: 'cancel' },
      ...actions.map((action) => ({
        text: action.label,
        onPress: action.run,
        ...(action.run === remove ? { style: 'destructive' as const } : {}),
      })),
    ])
  }
}

/**
 * Where a message sent from here sits in the transcript: on the right, as the host's copy of it will. Its children
 * stretch to the full row and the bubble puts itself on the right, so the bubble's width limit is measured against the
 * same width as the host's copy. Lining the children up on the right shrank the bubble's wrapper to its words, which
 * wrapped a long message onto an extra line and moved the conversation when the host's copy took its place.
 */
export const SENT_ROW = { alignSelf: 'stretch', alignItems: 'stretch', gap: 4 } as const

/**
 * The bubble of a message sent from here before the host has it: the sent message's own bubble, given the words the
 * host's copy will show, so the swap changes nothing on screen.
 */
export function SentBubble({
  text,
  waiting = false,
  files,
  computerId,
}: {
  text: string
  waiting?: boolean
  /** The files sent with it, drawn from this phone's own copy, as the host's copy will show them. */
  files?: Attachment[]
  computerId?: string
}) {
  // Inside the same message actions as the sent message: on iOS they make its words selectable, which lays the lines
  // out as the host's copy will, so the bubble keeps its height when that copy takes its place.
  return (
    <MessageActions text={visibleText(text)} from="user" files={files}>
      <UserBubble text={visibleText(text)} waiting={waiting} attachments={files} computerId={computerId} />
    </MessageActions>
  )
}

/**
 * A message that is still on the phone. On its way it looks like the sent message that will replace it, as on the
 * desktop, and the words stay for what needs the person: it is held for a host, or its delivery is in doubt.
 */
export function PendingBubble({
  item,
  computer,
  onEdit,
}: {
  item: OutboxItem
  computer: string
  /** Opens the message in the message box; it waits in its place until it is saved. */
  onEdit: (item: OutboxItem) => void
}) {
  const { c } = useTheme()
  const store = useStore()
  const { cancelOutbox, resendOutbox } = store
  const viewOnly = store.computers?.find((host) => host.id === item.computerId)?.access === 'viewer'
  // One open in the message box waits in its place, so it reads as waiting even with the host there.
  const delivering =
    item.state === 'accepted' ||
    (!viewOnly &&
      !item.held &&
      store.isOnline(item.computerId) &&
      (item.state === 'sending' || item.state === 'waiting'))
  const t = useT()
  const say = useSay()
  const [reviewing, setReviewing] = useState(false)
  const ModeIcon = item.mode === 'steer' ? CornerDownRight : item.mode === 'queue' ? ListPlus : Clock
  return (
    <>
      <Pressable
        disabled={delivering}
        accessibilityRole={delivering ? 'text' : 'button'}
        accessibilityLabel={
          delivering
            ? say('Sending: {0}', { 0: item.text })
            : say('Waiting to send: {0}. Tap to cancel', { 0: item.text })
        }
        onPress={() => {
          tap()
          confirmCancel(item, onEdit, cancelOutbox, say, resendOutbox)
        }}
        style={SENT_ROW}
      >
        <SentBubble text={item.text} waiting={!delivering} files={item.files} computerId={item.computerId} />
        {delivering ? null : (
          <View
            style={{
              flexDirection: 'row',
              alignSelf: 'flex-end',
              alignItems: 'center',
              gap: 5,
              paddingRight: 4,
              maxWidth: '86%',
            }}
          >
            <ModeIcon size={12} color={c.text2} />
            <T size={font.caption} tone="text2">
              {item.state === 'review'
                ? t.branchReviewBases
                : item.state === 'uncertain'
                  ? say('Check delivery on host')
                  : item.state === 'refused'
                    ? say('Not sent')
                    : item.state === 'sending'
                      ? say('Sending')
                      : item.mode === 'steer'
                        ? say('Steer')
                        : item.mode === 'queue'
                          ? say('Queued')
                          : say('Waiting')}{' '}
              ·{' '}
              {viewOnly
                ? VIEW_ONLY_WRITE_NOTICE[store.language]
                : item.held
                  ? say('Editing in the message box')
                  : item.state === 'uncertain' || item.state === 'refused' || item.state === 'review'
                    ? item.error && say(item.error)
                    : say('sends when {0} is back', { 0: computer })}{' '}
              ·{' '}
              <T size={font.caption} tone="accent" weight="600">
                {say('Cancel')}
              </T>
            </T>
          </View>
        )}
      </Pressable>
      {/* The row the sent message has, with the time it was sent, held from the start, so nothing changes as the
          host's copy takes its place. */}
      {delivering ? (
        <MessageFooter end at={item.createdAt} text={visibleText(item.text)} copyLabel={say('Copy message')} />
      ) : null}
      {!viewOnly && item.state === 'review' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.branchReviewBases}
          onPress={() => setReviewing(true)}
        >
          <T tone="accent">{t.branchReviewBases}</T>
        </Pressable>
      ) : null}
      {!viewOnly && reviewing && item.state === 'review' ? (
        <WorktreeBaseReview item={item} onClose={() => setReviewing(false)} />
      ) : null}
    </>
  )
}

/** Thin strip under the header while the chat's computer is unreachable. */
