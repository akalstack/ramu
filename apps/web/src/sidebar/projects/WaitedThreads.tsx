import { cn } from 'cn'
import type { StatusKind } from '@ramu/shared/tokens'
import type { Task } from '@ramu/shared/types'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import {
  WAITED_STATE_LABELS,
  waitedThreadsLine,
  type WaitedThreadState,
  type WaitedThreadsLine,
} from '@ramu/shared/chat/waitedThreads'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { StatusGlyph } from '@/components/status-glyph'
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { t, useLanguage } from '../../i18n'

/** What a row says while its agent waits on other threads, by name or count; null when it waits on none. */
export const rowWaits = (task: Task): WaitedThreadsLine | null =>
  waitedThreadsLine(threadLifecycle(task, task.goalState).waiting, task.waitingOn)

/** A waited thread's mark in the list, in the one status language. */
const GLYPH: Record<WaitedThreadState, StatusKind> = {
  working: 'running',
  waiting: 'idle',
  'needs-you': 'needs-you',
  failed: 'failed',
  stopped: 'idle',
  finished: 'done',
}

const TONE: Record<WaitedThreadsLine['tone'], string> = {
  // Threads at work are work under way, in the running colour.
  quiet: 'text-(--run)',
  need: 'text-need',
  bad: 'text-bad',
}

/**
 * A row's words while its agent waits on other threads ("2 threads working", "Plugins index needs you"). Hovering or
 * clicking them lists those threads with where each stands, and choosing one opens it.
 */
export function WaitedThreadsWord({
  waits,
  className,
  onOpen,
}: {
  waits: WaitedThreadsLine
  className?: string
  onOpen: (threadId: string) => void
}) {
  useLanguage()
  const text = t(waits.text, waits.values)
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={250}
        render={
          <Button
            variant="ghost"
            size="xs"
            className={cn(
              'task-state-word task-waits h-4 min-h-4 min-w-0 justify-start truncate rounded-(--radius-s) px-0.5 -mx-0.5 text-caption! font-medium leading-4 hover:bg-hover',
              TONE[waits.tone],
              className,
            )}
          />
        }
        aria-label={t('{0}. Show the threads it waits on', { 0: text })}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <span className="truncate">{text}</span>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        className="w-72 gap-1 p-1.5 rounded-(--radius-m) bg-card text-foreground ring-0 shadow-(--shadow-float)"
        onClick={(e) => e.stopPropagation()}
      >
        <PopoverHeader className="px-1.5 pt-1 pb-0.5">
          <PopoverTitle className="m-0 text-caption font-medium text-muted-foreground">
            {t('Threads it waits on')}
          </PopoverTitle>
        </PopoverHeader>
        {waits.threads.map((thread) => (
          <RowButton key={thread.threadId} size="sm" className="waited-thread" onClick={() => onOpen(thread.threadId)}>
            <StatusGlyph status={GLYPH[thread.state]} size={12} label={null} />
            <span className="min-w-0 flex-1 truncate text-foreground">{thread.title}</span>
            <span
              className={cn(
                'flex-none text-caption',
                thread.state === 'needs-you'
                  ? 'text-need'
                  : thread.state === 'failed'
                    ? 'text-bad'
                    : 'text-muted-foreground',
              )}
            >
              {t(WAITED_STATE_LABELS[thread.state])}
            </span>
          </RowButton>
        ))}
      </PopoverContent>
    </Popover>
  )
}
