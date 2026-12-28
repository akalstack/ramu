import { Fragment } from 'react'
import type { PullRequestTotal } from '@ramu/shared/pullRequestState'
import { cn } from 'cn'
import { t } from '../i18n'
import { PullRequestStateMark } from './PullRequestIcon'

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
