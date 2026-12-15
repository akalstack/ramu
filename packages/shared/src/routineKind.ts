// What a routine does, chosen first in its form: send a message as written (no model call) or run an agent. Stored
// routines carry no such field; it follows from what they hold.
import type { RoutineInput } from './types/routine'

export type RoutineKind = 'message' | 'agent'

/** The form's first choice, in English for the editors to translate. */
export const KIND_CHOICES: { value: RoutineKind; label: string; hint: string }[] = [
  { value: 'message', label: 'Send a message', hint: 'Sent exactly as written. No AI, free.' },
  { value: 'agent', label: 'Run an agent', hint: 'Does work for you. Uses your plan.' },
]

/** What a list row says of each kind and its cost. */
export const KIND_TAGS: Record<RoutineKind, string> = { message: 'Free message', agent: 'Agent · uses plan' }

/** What the detail and the form's summary say of each kind and its cost. */
export const KIND_FACTS: Record<RoutineKind, string> = {
  message: 'Sends a message as written. No AI, free.',
  agent: 'Runs an agent. Uses your plan.',
}

/** A routine sending into a chat or thread runs that agent, even a wait whose message Ramu writes. */
export const routineKind = (routine: Pick<RoutineInput, 'prompt' | 'targetTaskId'>): RoutineKind =>
  routine.prompt.trim() || routine.targetTaskId ? 'agent' : 'message'

/** Text one kind lent the other when the choice changed, taken back if it comes back untouched. */
export interface Carried {
  from: RoutineKind
  text: string
  message: string | undefined
}

const set = (input: RoutineInput, message: string | undefined): RoutineInput => {
  const { message: _old, ...rest } = input
  return message === undefined ? rest : { ...rest, message }
}

/**
 * The form after the choice changes to `to`. Each kind keeps what was typed in it; a kind whose text is still empty
 * starts with what was typed in the other, so nothing seems lost.
 */
export function switchKind(
  input: RoutineInput,
  to: RoutineKind,
  carried: Carried | null,
): { input: RoutineInput; carried: Carried | null } {
  if (carried && carried.from === to) {
    const untouched =
      carried.from === 'agent'
        ? input.message === carried.text
        : input.prompt === carried.text && !input.message?.trim()
    if (untouched)
      return {
        input: set(carried.from === 'agent' ? input : { ...input, prompt: '' }, carried.message),
        carried: null,
      }
  }
  if (to === 'message' && !input.message?.trim() && input.prompt.trim()) {
    const text = input.prompt.slice(0, 4000)
    return { input: set(input, text), carried: { from: 'agent', text, message: input.message } }
  }
  // The message becomes the task rather than being sent beside it as well.
  if (to === 'agent' && !input.prompt.trim() && input.message?.trim()) {
    const text = input.message
    return {
      input: set({ ...input, prompt: text }, undefined),
      carried: { from: 'message', text, message: text },
    }
  }
  return { input, carried: null }
}

/** What is saved: only the chosen kind's fields, so a field left behind by the other never changes what happens. */
export function inputForKind(input: RoutineInput, kind: RoutineKind): RoutineInput {
  if (kind === 'agent') {
    const { deliver: _deliver, ...rest } = input
    return rest
  }
  const { steps: _steps, readOnly: _readOnly, thread: _thread, ...rest } = input
  return { ...rest, prompt: '', targetTaskId: null }
}
