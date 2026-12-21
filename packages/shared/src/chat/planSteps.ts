// An agent's plan as a transcript shows it, the same on the desktop and the phone: each step's status mark and word.
import type { StatusKind } from '../tokens'
import type { AgentEvent } from '../types'

type PlanStatus = Extract<AgentEvent, { kind: 'plan' }>['entries'][number]['status']

/** The word is an English catalog key, read out with the step since the mark alone says it on screen. */
export const PLAN_STEPS: Record<PlanStatus, { glyph: StatusKind; label: string }> = {
  completed: { glyph: 'done', label: 'Completed' },
  in_progress: { glyph: 'running', label: 'In progress' },
  pending: { glyph: 'idle', label: 'Pending' },
}

export const planDone = (entries: readonly { status: string }[]) =>
  entries.filter((entry) => entry.status === 'completed').length

/**
 * How far an unfinished plan is, for the thread's summary: the steps done, how many there are, and the one under way
 * (or next). Null without a plan and once every step is done, when there is nothing left to follow.
 */
export function planProgress(
  entries: readonly { content: string; status: PlanStatus }[] | null | undefined,
): { done: number; total: number; step: string } | null {
  const current =
    entries?.find((entry) => entry.status === 'in_progress') ?? entries?.find((entry) => entry.status === 'pending')
  return entries && current ? { done: planDone(entries), total: entries.length, step: current.content } : null
}
