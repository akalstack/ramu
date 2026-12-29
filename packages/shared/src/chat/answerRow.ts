import type { AgentQuestion } from '../types/agent'
import { ACTION_CANT, ACTION_DONE, questionKey } from './questions'
import type { RowActionRequest } from './threadRowView'

/** The one thing a request asks the person to go and do, with the answers it takes; null for any other question. */
export function actionRequest(
  sessionId: string,
  requestId: string,
  questions: readonly AgentQuestion[],
): RowActionRequest | null {
  const [question] = questions
  if (questions.length !== 1 || !question?.open || !question.options.length || question.multiSelect) return null
  return {
    sessionId,
    requestId,
    place: question.open,
    key: questionKey(question),
    answers: question.options.map((option) => option.label),
  }
}

/** Which of the row's buttons stands out: the place first, and once it has been opened the answer that says it is done. */
export const actionLook = (answer: string, opened: boolean): 'main' | 'plain' | 'quiet' =>
  answer === ACTION_CANT ? 'quiet' : answer === ACTION_DONE && opened ? 'main' : 'plain'

/** What one row of answers holds on a phone's card, in letters, with each answer's own padding and the mark's words. */
const ROW_LETTERS = 44
const ANSWER_PADDING = 4
const RECOMMENDED_MARK = 13

/** Whether two or three choices are short enough to stand side by side. `extra` is room for a mark beside one. */
export function labelsFitRow(labels: readonly string[], scale = 1, extra = 0): boolean {
  if (labels.length < 2 || labels.length > 3) return false
  return labels.reduce((sum, label) => sum + label.length + ANSWER_PADDING, extra) * scale <= ROW_LETTERS
}

/**
 * Whether a question's answers stand side by side: two or three short ones to choose one from, with nothing to read
 * under them. `scale` is how much larger than usual the person reads.
 */
export function answersFitRow(questions: readonly AgentQuestion[], scale = 1): boolean {
  const [question] = questions
  if (questions.length !== 1 || !question || question.open || question.multiSelect) return false
  const { options, recommended } = question
  if (options.some((option) => option.description?.trim() || option.group || option.more)) return false
  return labelsFitRow(
    options.map((option) => option.label),
    scale,
    recommended ? RECOMMENDED_MARK : 0,
  )
}

/** The least of a place's label that still says where it goes, with its icon. */
const PLACE_LETTERS = 14

/** Whether a place's button, its label shortened if need be, stands beside answers with these words. */
export const actionRowFits = (answers: readonly string[], scale = 1): boolean =>
  answers.reduce((sum, answer) => sum + answer.length + ANSWER_PADDING, PLACE_LETTERS) * scale <= ROW_LETTERS

/** How far a request to act has come on this device: its place opened, the answer on its way, and why one failed. */
export interface ActionProgress {
  opened: boolean
  sending: string | null
  error: string | null
}

const NONE: ActionProgress = { opened: false, sending: null, error: null }
/** Requests held at once: far more than ever wait, so old ones go without anyone having to clear them. */
const HELD = 100
const progress = new Map<string, ActionProgress>()
const listeners = new Set<() => void>()

function put(requestId: string, next: Partial<ActionProgress>) {
  const now = { ...actionProgress(requestId), ...next }
  progress.delete(requestId)
  progress.set(requestId, now)
  if (progress.size > HELD) progress.delete(progress.keys().next().value!)
  for (const listener of listeners) listener()
}

/** Shared by every card of one request, so its thread, the thread that started it and Needs you read the same. */
export const actionProgress = (requestId: string): ActionProgress => progress.get(requestId) ?? NONE

export function subscribeActions(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** The person went to the place, so answering is the next step. */
export function actionOpened(requestId: string): void {
  if (!actionProgress(requestId).opened) put(requestId, { opened: true })
}

/**
 * Sends an answer once: a second tap while it is on its way, or after it arrived, does nothing. One that failed says
 * why and can be sent again.
 */
export async function sendAction(requestId: string, answer: string, send: () => Promise<unknown>): Promise<void> {
  if (actionProgress(requestId).sending !== null) return
  put(requestId, { sending: answer, error: null })
  try {
    await send()
  } catch (error) {
    put(requestId, { sending: null, error: error instanceof Error ? error.message : String(error) })
  }
}
