import { Fragment } from 'react'
import { outsideRepository } from '@ramu/shared/pullRequests'
import { pullRequestNeedsWords, type PullRequestGlance, type PullRequestTotal } from '@ramu/shared/pullRequestState'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { t } from '../i18n'
import { PullRequestStateMark, StateWord } from './PullRequestIcon'

/** How a thread's pull requests stand, on one line: "2 failed · 4 checks running · 36 merged", each with its mark. */
export function PullRequestTotals({ totals }: { totals: readonly PullRequestTotal[] }) {
  const words = totals.map(({ label, values }) => t(label, values))
  return (
    <span className="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap" title={words.join(' · ')}>
      {totals.map((total, index) => (
        <Fragment key={total.key}>
          {index > 0 && <span aria-hidden="true">·</span>}
          <span
            // What comes later matters less, so it gives way first when the line is short.
            className={cn('inline-flex min-w-0 items-center gap-1', index ? 'shrink-[2]' : 'flex-none')}
            data-pr-total={total.key}
          >
            <span className="flex-none">
              <PullRequestStateMark icon={total.icon} tone={total.tone} size={12} />
            </span>
            <span className="min-w-0 truncate text-foreground/90 tabular-nums">{words[index]}</span>
          </span>
        </Fragment>
      ))}
    </span>
  )
}

/**
 * One pull request on one line: its mark, number and title, cut where the line ends. Its status is in words only where
 * `words` asks and it needs attention; otherwise the mark says it, with the words for those who hover or listen.
 */
export function PullRequestLine({
  row: { pr, badge },
  words = false,
  detail,
  onOpen,
}: {
  row: PullRequestGlance['rows'][number]
  words?: boolean
  /** What it waits on, for the tooltip. */
  detail?: string | null
  onOpen: () => void
}) {
  const state = t(badge.label, badge.values)
  const said = words && pullRequestNeedsWords(badge)
  const place = outsideRepository(pr.repoId)
  return (
    <Button
      variant="ghost"
      size="sm"
      className="m-0 flex h-5 min-h-0 w-full min-w-0 justify-start gap-1.5 rounded-none border-0 bg-transparent! p-0 text-left text-caption font-normal shadow-none hover:bg-transparent hover:underline"
      title={[`#${pr.number} ${pr.title}`, place, detail || state].filter(Boolean).join('\n')}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
    >
      {!said && (
        <span className="flex-none">
          <PullRequestStateMark icon={badge.icon} tone={badge.tone} size={12} />
          <span className="sr-only">{state}</span>
        </span>
      )}
      <span className="flex-none text-muted-foreground tabular-nums">#{pr.number}</span>
      <span className="min-w-0 flex-1 truncate">{pr.title}</span>
      {said && <StateWord state={badge} className="max-w-[45%] min-w-0 flex-initial overflow-hidden" />}
    </Button>
  )
}
