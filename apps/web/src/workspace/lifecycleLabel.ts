import type { Task } from '@ramu/shared/types'
import { lifecycleChip, threadLifecycle, type LifecycleTone } from '@ramu/shared/chat/threadLifecycle'
import type { Tone } from '../components/tone'
import { t } from '../i18n'

const TONE: Record<LifecycleTone, Tone> = {
  running: 'accent',
  person: 'warn',
  quiet: 'neutral',
  good: 'ok',
  bad: 'bad',
}

/** The words for where a thread is in its run, with their colour, the same in every place that names the state. */
export function lifecycleLabel(task: Task): { text: string; tone: Tone } | null {
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  // A thread nothing was sent to yet has no state worth a chip.
  if (lifecycle.state === 'queued' && !lifecycle.waiting) return null
  const chip = lifecycleChip(lifecycle)
  return { text: t(chip.label, chip.values), tone: TONE[chip.tone] }
}
