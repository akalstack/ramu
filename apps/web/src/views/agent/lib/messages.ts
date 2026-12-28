import { t as translate } from '../../../i18n'
import { CUT_OFF_SEND, UNANSWERED_SEND, OUTBOX_LIMIT } from '../../../composer/outbox'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import { plainSystemError } from '@ramu/shared/systemErrors'

/** The part of a sent message you wrote, without what Ramu added around it for the agent. */
export const visibleText = (text: string): string => visibleMessage(text)

/** Why a message is marked. One cut off by closing the app may have arrived, so it is never called unsent. */
export const unsentReason = (error: string | undefined): string =>
  error === CUT_OFF_SEND || error === UNANSWERED_SEND
    ? translate(error)
    : error
      ? translate('Not sent: {0}', { 0: plainReason(error) })
      : translate('Not sent')

/** A raw system error (ENOENT, ECONNREFUSED…) as plain words naming only the file; a host's own sentence as it is. */
const plainReason = (error: string) => {
  const plain = plainSystemError(error)
  return plain ? translate(plain.text, plain.values) : error
}

/** The raw words behind an unsent message's plain reason, for Details; null when the reason already shows them. */
export const unsentDetail = (error: string | undefined): string | null =>
  error && plainSystemError(error) ? error : null

/** What a message says while it waits for its files, or for an earlier message's. */
export const waitingSendNote = (waits: { at: number; total: number } | 'earlier'): string =>
  waits === 'earlier'
    ? translate('Sends after the message before it')
    : translate('Sending · uploading {0} of {1}', { 0: waits.at, 1: waits.total })

/** The error for a full outbox: messages wait on this device while the host is unreachable, up to a limit. */
export const outboxFullError = (hostName: string) =>
  new Error(
    translate('{0} messages are already waiting. Remove one or wait for {1} to reconnect.', {
      0: OUTBOX_LIMIT,
      1: hostName,
    }),
  )
