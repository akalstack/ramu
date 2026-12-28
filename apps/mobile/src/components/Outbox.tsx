import { VIEW_ONLY_WRITE_NOTICE } from '../runtime/viewerAccess'
import { useState } from 'react'
import type { Attachment } from '@ramu/shared/types'
import { useSay, useT } from '../i18n'
import { WorktreeBaseReview } from './WorktreeBaseReview'
import { ActionSheetIOS, Alert, Platform, Pressable, View } from 'react-native'
import { Clock, CornerDownRight, ListPlus } from '../icons'
import { font, useTheme } from '../theme'
import { useStore, type OutboxItem } from '../runtime/store'
import { Button, T, tap } from './ui'
import { SheetSlot } from './SheetSlot'
import { MessageActions, MessageFooter, UserBubble } from './Transcript'
import { heldBehind, visibleText } from '../runtime/transcript'
import { uploadStep } from '@ramu/shared/outbox'
import type { TranslationValues } from '@ramu/shared/i18n'
import { uploadsLeft } from '../runtime/messageUploads'
import { copyText } from '../runtime/feedback'
import { plainSystemError } from '@ramu/shared/systemErrors'

/**
 * Asks what to do with an outbox item: send it now (again, when in doubt or refused, or ahead of the message holding it
 * back), edit it in the message box where it stays in its place, or delete it.
 */
export function confirmCancel(
  item: OutboxItem,
  onEdit: ((item: OutboxItem) => void) | undefined,
  cancel: ((id: string) => string | undefined) | undefined,
  say: (text: string, values?: TranslationValues) => string,
  resend?: (id: string) => void,
  sendWithout?: (id: string) => void,
) {
  const first = item.kind === 'chat'
  const title = first ? say('Cancel this new thread?') : say('Cancel this message?')
  const message =
    item.state === 'uncertain' && item.once
      ? say('The host did not confirm it yet. Ramu sends it again by itself, and the host never takes it twice.')
      : item.state === 'uncertain'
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
  const again = item.state === 'uncertain' || item.state === 'refused'
  const left = uploadsLeft(item)
  const missing = left.length === 1 ? item.files?.find((file) => file.id === left[0])?.name : undefined
  const rest = !!item.text.trim() || (item.attachments?.length ?? 0) > left.length
  const actions = [
    ...(resend &&
    (!first || left.length) &&
    !item.held &&
    (again || (!left.length && (item.state ?? 'waiting') === 'waiting'))
      ? [{ label: again ? say('Send again') : say('Send now'), run: () => resend(item.id) }]
      : []),
    ...(sendWithout && item.state === 'refused' && left.length && rest
      ? [
          {
            label: missing
              ? say('Send without {0}', { 0: missing })
              : say('Send without the {0} files', { 0: left.length }),
            run: () => sendWithout(item.id),
          },
        ]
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
 * Whether a message still on the phone reads as sent: the host has it, or it is going out now. One open in the message
 * box waits in its place, and one held back by another in its thread (`blocked`, see `heldBehind`) waits for it, so
 * each reads as waiting even with the host there.
 */
export function outboxDelivering(item: OutboxItem, online: boolean, viewOnly: boolean, blocked = false): boolean {
  return (
    item.state === 'accepted' ||
    (!uploadsLeft(item).length &&
      !viewOnly &&
      !item.held &&
      !blocked &&
      online &&
      (item.state === 'sending' || item.state === 'waiting'))
  )
}

/**
 * The line under a message that is still on the phone. Its bubble is the sent message's own row (see the chat
 * screen), so only this line changes when the host's copy takes its place. On its way it is the sent message's own
 * time and Copy, as on the desktop; the words stay for what needs the person: it is held for a host, or its delivery
 * is in doubt. Either way it is one line of the footer's height, so the bubble's bottom does not move.
 */
export function OutboxFooter({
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
  const { cancelOutbox, resendOutbox, sendWithoutFiles } = store
  const viewOnly = store.computers?.find((host) => host.id === item.computerId)?.access === 'viewer'
  const blocked = !!heldBehind(store.outbox, item)
  const delivering = outboxDelivering(item, store.isOnline(item.computerId), viewOnly, blocked)
  const t = useT()
  const say = useSay()
  const [reviewing, setReviewing] = useState(false)
  const text = visibleText(item.text)
  // A raw system error reads as plain words; its own words stay one tap away under Details.
  const plain = item.error ? plainSystemError(item.error) : null
  const act = () => confirmCancel(item, onEdit, cancelOutbox, say, resendOutbox, sendWithoutFiles)
  // On its way it still offers what can be done with it, so a send that never settles never leaves the person stuck.
  if (delivering)
    return (
      <MessageFooter
        end
        at={item.createdAt}
        text={text}
        copyLabel={say('Copy message')}
        onEdit={!viewOnly && item.state !== 'sending' && item.state !== 'accepted' ? act : undefined}
      />
    )
  const step = uploadStep(item.attachments, item.uploads)
  const ModeIcon = item.mode === 'steer' ? CornerDownRight : item.mode === 'queue' ? ListPlus : Clock
  const doubt = item.state === 'uncertain' || item.state === 'refused' || item.state === 'review'
  const state =
    item.state === 'uncertain'
      ? item.once
        ? say('Trying again')
        : say('Check delivery on host')
      : item.state === 'refused' || item.state === 'review'
        ? say('Not sent')
        : item.state === 'sending'
          ? say('Sending')
          : item.mode === 'steer'
            ? say('Steer')
            : item.mode === 'queue'
              ? say('Queued')
              : say('Waiting')
  const why = viewOnly
    ? VIEW_ONLY_WRITE_NOTICE[store.language]
    : item.held
      ? say('Open in the message box')
      : doubt
        ? item.error && (plain ? say(plain.text, plain.values) : say(item.error))
        : blocked
          ? say('Waiting for the message above')
          : step && store.isOnline(item.computerId)
            ? say('Sending · uploading {0} of {1}', { 0: step.at, 1: step.total })
            : say('Sends when {0} is back', { 0: computer })
  // The line is one line beside Cancel on a narrow phone. A reason too long for that, why it was not sent or why this
  // device may not send it, stays whole under Details; otherwise the reason says enough alone, next to the mode's icon.
  const long = viewOnly || (doubt && !!why)
  const line = viewOnly ? `${state} · ${say('View only')}` : doubt ? state : why
  const detail = [long ? why : null, plain?.detail].filter(Boolean).join('\n\n')
  return (
    <MessageFooter
      end
      text={text}
      copyLabel={say('Copy message')}
      status={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={say('Waiting to send: {0}. Tap to cancel', { 0: text })}
            hitSlop={8}
            onPress={() => {
              tap()
              act()
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}
          >
            <ModeIcon size={12} color={c.text2} />
            <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
              {line}
            </T>
            <T size={font.caption} tone="text2" numberOfLines={1}>
              ·{' '}
              <T size={font.caption} tone="accent" weight="600">
                {say('Cancel')}
              </T>
            </T>
          </Pressable>
          {detail ? (
            <Button
              kind="link"
              size="sm"
              title={say('Details')}
              onPress={() =>
                Alert.alert(say('Details'), detail, [
                  { text: say('Copy'), onPress: () => void copyText(detail) },
                  { text: say('OK'), style: 'cancel' },
                ])
              }
            />
          ) : null}
          {!viewOnly && item.state === 'review' ? (
            <Button
              kind="link"
              size="sm"
              title={say('Review')}
              accessibilityLabel={t.branchReviewBases}
              onPress={() => setReviewing(true)}
            />
          ) : null}
          <SheetSlot>
            {!viewOnly && reviewing && item.state === 'review' ? (
              <WorktreeBaseReview item={item} onClose={() => setReviewing(false)} />
            ) : null}
          </SheetSlot>
        </View>
      }
    />
  )
}

/** Thin strip under the header while the chat's computer is unreachable. */
