import { t as translate } from '../../../i18n'
import { CUT_OFF_SEND, UNANSWERED_SEND, OUTBOX_LIMIT } from '../../../composer/outbox'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'

/** The part of a sent message you wrote, without what Ramu added around it for the agent. */
export const visibleText = (text: string): string => visibleMessage(text)

/** Markdown block quote of `text`, one `> ` per line. */
export const quoteLines = (text: string): string =>
  text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')

/** Why a message is marked. One cut off by closing the app may have arrived, so it is never called unsent. */
export const unsentReason = (error: string | undefined): string =>
  error === CUT_OFF_SEND || error === UNANSWERED_SEND
    ? translate(error)
    : error
      ? translate('Not sent: {0}', { 0: error })
      : translate('Not sent')

/** The error for a full outbox: messages wait on this device while the host is unreachable, up to a limit. */
export const outboxFullError = (hostName: string) =>
  new Error(
    translate('{0} messages are already waiting. Remove one or wait for {1} to reconnect.', {
      0: OUTBOX_LIMIT,
      1: hostName,
    }),
  )
