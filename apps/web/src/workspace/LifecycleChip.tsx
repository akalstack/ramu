import type { Task } from '@ramu/shared/types'
import { lifecycleChip, threadLifecycle, type LifecycleTone } from '@ramu/shared/chat/threadLifecycle'
import { Pill, type Tone } from '../components/tone'
import { t, useLanguage } from '../i18n'

const TONE: Record<LifecycleTone, Tone> = {
  running: 'accent',
  person: 'warn',
  quiet: 'neutral',
  good: 'ok',
  bad: 'bad',
}

/** The lifecycle chip's words, the same in every place that names the state. */
export function lifecycleLabel(task: Task): { text: string; tone: Tone } | null {
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  // A thread nothing was sent to yet has no state worth a chip.
  if (lifecycle.state === 'queued' && !lifecycle.waiting) return null
  const chip = lifecycleChip(lifecycle)
  return { text: t(chip.label, chip.values), tone: TONE[chip.tone] }
}

/**
 * Where a thread is in its run, as one chip shared by the thread header, its hover card and its card in Ramu's chat:
 * Queued, Running, Waiting on …, Verified, Delivered or Archived, in the colours of the sidebar's marks.
 */
export function LifecycleChip({
  task,
  size,
  className,
}: {
  task: Task
  size?: 'micro' | 'caption'
  className?: string
}) {
  useLanguage()
  const label = lifecycleLabel(task)
  if (!label) return null
  return (
    <Pill tone={label.tone} size={size} className={className} title={label.text} data-lifecycle="">
      <span className="truncate">{label.text}</span>
    </Pill>
  )
}
