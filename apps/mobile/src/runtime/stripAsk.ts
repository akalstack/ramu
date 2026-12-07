import type { ThreadInputRequest } from '@ramu/shared/types'

/**
 * How the main chat's strip answers what a thread waits on: `choices` when every request is a single question with a
 * few one-tap choices, `card` when the thread's own request cards can show (an approval, a form, a sign-in), and `open`
 * when only the thread can answer it, because the phone does not have the thread or the person cannot write there.
 */
export function stripAskMode(
  requests: readonly ThreadInputRequest[],
  { haveThread, writable }: { haveThread: boolean; writable: boolean },
): 'choices' | 'card' | 'open' {
  if (!writable || !requests.length) return 'open'
  if (requests.every((request) => request.kind === 'question' && request.choices)) return 'choices'
  return haveThread ? 'card' : 'open'
}

/** The `agent.replyQuestion` arguments a choice sends: the same reply the thread view sends for that option. */
export function choiceReply(
  request: ThreadInputRequest,
  option: string,
): [sessionId: string, requestId: string, answers: Record<string, string>] | null {
  if (!request.choices || !request.choices.options.includes(option)) return null
  return [request.sessionId, request.requestId, { [request.choices.key]: option }]
}
