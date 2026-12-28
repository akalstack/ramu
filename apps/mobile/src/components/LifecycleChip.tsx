import { lifecycleChip, threadLifecycle, type LifecycleTone } from '@ramu/shared/chat/threadLifecycle'
import { useSay } from '../i18n'
import type { Chat } from '../runtime/types'
import { Pill } from './ui'

/** The phone's tone for each chip tone, so a step drawn beside the chip reads in its colour. */
const LIFECYCLE_TONE: Record<LifecycleTone, 'accent' | 'need' | 'text2' | 'ok' | 'bad'> = {
  running: 'accent',
  person: 'need',
  quiet: 'text2',
  good: 'ok',
  bad: 'bad',
}

/**
 * Where a thread is in its run, as the desktop's chip says it: Queued, Running, Waiting on …, Verified, Delivered or
 * Archived, in the same colours. Nothing for a thread nothing was sent to yet.
 */
export function LifecycleChip({ chat, lines }: { chat: Chat; lines?: number }) {
  const say = useSay()
  const goal = chat.goal ?? chat.goalState
  const lifecycle = threadLifecycle(chat, goal, chat.lifecycle)
  if (lifecycle.state === 'queued' && !lifecycle.waiting) return null
  const chip = lifecycleChip(lifecycle)
  return (
    <Pill tone={LIFECYCLE_TONE[chip.tone]} lines={lines}>
      {say(chip.label, chip.values)}
    </Pill>
  )
}
