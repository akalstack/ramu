import { useEffect, useMemo, useState } from 'react'
import { threadPullRequestMark } from '@ramu/shared/chat/threadStates'
import { workPullFilter, type WorkPullView } from '@ramu/shared/chat/workViews'
import type { ListSteps } from '@ramu/shared/listSteps'
import { ItemSwitcher, SwitchList, useItemSteps, type SwitchRow } from '../components/item-switcher'
import { PullRequestStateMark } from '../git/PullRequestIcon'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { useWorkList, type WorkContents } from './useWorkContents'

type PullItems = WorkContents['pullRequests']
export type PullList = ReturnType<typeof useWorkList<PullRow, ReturnType<typeof workPullFilter>, unknown, never>>
type PullRow = ReturnType<PullItems['list']['view']>['rows'][number]

export const isOpenPull = ({ pullRequest }: Pick<PullRow, 'pullRequest'>) => pullRequest.state === 'open'

/** Previous, next and the list to pick from, for the pull request open in a chat's Pull requests tab. */
export function PullRequestSwitcher({
  items,
  list,
  view,
  narrowed,
  open,
  steps,
  onShow,
  onAll,
}: {
  items: PullItems
  /** What the tab shows of them. */
  list: PullList
  view: WorkPullView
  narrowed: boolean
  /** The address of the open one. */
  open: string
  steps: ListSteps
  onShow: (row: PullRow) => void
  onAll: () => void
}) {
  // The open ones come first, so once a finished one is read there are no more of them.
  const more = list.more && (steps.part === 'done' || list.rows.every(isOpenPull))
  const ways = useItemSteps({
    keys: steps.keys,
    open,
    total: more ? Math.max(list.counts?.[steps.part] ?? 0, steps.keys.length) : steps.keys.length,
    more,
    ready: !list.loading && !list.error,
    // Worth reading on for only where the list is sure to have it.
    seeks: !narrowed,
    onMore: list.next,
    onGo: (url) => {
      const row = list.rows.find(({ pullRequest }) => pullRequest.url === url)
      if (row) onShow(row)
    },
  })
  return (
    <ItemSwitcher
      steps={ways}
      names={{
        previous: t('Previous pull request'),
        next: t('Next pull request'),
        choose: t('Switch pull request'),
      }}
      list={
        list.total > 1
          ? (close) => (
              <PullRequestChoices
                items={items}
                list={list}
                view={view}
                open={open}
                steps={steps}
                onPick={(row) => {
                  close()
                  onShow(row)
                }}
                onAll={() => {
                  close()
                  onAll()
                }}
              />
            )
          : null
      }
    />
  )
}

/** The pull requests to pick from: the open ones in the arrows' order, then the merged and closed under their fold. */
function PullRequestChoices({
  items,
  list,
  view,
  open,
  steps,
  onPick,
  onAll,
}: {
  items: PullItems
  list: PullList
  view: WorkPullView
  open: string
  steps: ListSteps
  onPick: (row: PullRow) => void
  onAll: () => void
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [doneOpen, setDoneOpen] = useState(steps.part === 'done')
  const seeks = !!query.trim()
  const showsDone = seeks || doneOpen
  // Typed words narrow what the tab's own search and filters already leave, without changing the tab's rows.
  const words = [view.query.trim(), query.trim()].filter(Boolean).join(' ')
  const own = useMemo(() => items.list.another(), [items.list])
  const found = useWorkList({ list: own, hosts: items.hosts }, workPullFilter({ ...view, query: words }))
  const { rows, more, loading, error, counts, next } = seeks ? found : list
  const rank = new Map(steps.keys.map((url, at) => [url, at]))
  const place = (row: PullRow) => rank.get(row.pullRequest.url) ?? steps.keys.length
  const active = rows.filter(isOpenPull)
  const done = rows.filter((row) => !isOpenPull(row))
  // Nobody asks for the rest of the open ones, nor for the first of the others behind them.
  const wants = more && !loading && !error && !done.length && (showsDone || active.length < (counts?.open ?? 0))
  useEffect(() => {
    if (wants) next()
  }, [wants, rows.length, next])
  const total = more ? Math.max(counts?.done ?? 0, done.length) : done.length
  return (
    <SwitchList
      label={t('Switch pull request')}
      search={t('Search pull requests')}
      query={query}
      onQuery={setQuery}
      value={open}
      rows={(steps.part === 'open' ? [...active].sort((a, b) => place(a) - place(b)) : active).map(rowOf)}
      done={{
        label: t('Merged and closed'),
        total,
        open: showsDone,
        onToggle: seeks ? null : () => setDoneOpen(!doneOpen),
        rows: done.map(rowOf),
        more: more || error ? { label: error ? t('Try again') : t('Load more pull requests'), run: next } : null,
        ...(error ? { note: error } : null),
      }}
      all={{ label: t('View all pull requests'), run: onAll }}
      onPick={(url) => {
        const row = rows.find(({ pullRequest }) => pullRequest.url === url)
        if (row) onPick(row)
      }}
    />
  )
}

const rowOf = ({ pullRequest, updatedAt }: PullRow): SwitchRow => ({
  value: pullRequest.url,
  label: pullRequest.title,
  end: (
    <span className="flex flex-none items-center gap-2 text-caption text-(--text-3) tabular-nums">
      #{pullRequest.number}
      <PullRequestStateMark {...threadPullRequestMark(pullRequest)} />
      {updatedAt ? timeAgo(updatedAt) : null}
    </span>
  ),
})
