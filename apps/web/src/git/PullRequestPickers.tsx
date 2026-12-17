import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Settings2, Target, User, X } from '@/icons'
import { cn } from 'cn'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS } from '@/components/button-classes'
import { MiddleCut } from '@/components/middle-cut'
import type { PullRequestCandidates, PullRequestWrite } from '@ramu/shared/types'
import {
  allPickOptions,
  currentPick,
  filterPickOptions,
  labelColor,
  offersPick,
  peopleFromRecent,
  pickProblem,
  pickWrite,
  singlePick,
  searchesPeople,
  togglePick,
  withFound,
  withPick,
  type PullRequestPickerKind,
  type PullRequestPickerOption,
} from '@ramu/shared/pullRequestPickers'
import { formatCount, t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { CommentAvatar } from './CommentAvatar'
import { capReviewers, reviewerRows, type ReviewerStatus } from './pullRequestChips'
import { REVIEWER_STATUS_TEXT, ReviewerAvatar } from './ReviewerAvatar'
import { ForgeProblemNote } from './ForgeProblemNote'

const TEXT: Record<PullRequestPickerKind, { title: string; search: string; none: string }> = {
  reviewers: {
    title: 'Reviewers',
    search: 'Search people, or type a login',
    none: 'No reviewers',
  },
  assignees: {
    title: 'Assignees',
    search: 'Search people, or type a login',
    none: 'No one assigned',
  },
  labels: { title: 'Labels', search: 'Search labels, or type a new one', none: 'No labels' },
  milestone: { title: 'Milestone', search: 'Search milestones', none: 'No milestone' },
}

/** People, labels and milestones the service offers for a pull request (`url` null for one not opened yet). */
export function usePullRequestCandidates(taskId: string, repoId: string, url: string | null, enabled = true) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  return useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestCandidates', taskId, repoId, url),
    queryFn: () => call('forge.pullRequestCandidates', taskId, repoId, url, false),
    staleTime: 60_000,
    enabled,
  })
}

/** How long typing rests before the service is searched, so each keystroke does not cost a request. */
const SEARCH_DELAY_MS = 300

/**
 * People the service finds for what is typed in a reviewer or assignee picker, beyond the first page it listed; none
 * until two letters are typed and typing pauses.
 */
function usePeopleSearch(source: PickerSource, kind: PullRequestPickerKind, query: string) {
  const host = useHost()
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const typed = searchesPeople(kind, query) ? query.trim().replace(/^@/, '') : ''
    const timer = setTimeout(() => setSettled(typed), typed ? SEARCH_DELAY_MS : 0)
    return () => clearTimeout(timer)
  }, [kind, query])
  const found = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestPeople', source.taskId, source.repoId, source.url, settled),
    queryFn: () =>
      queryInvokerFor(host.id)('forge.pullRequestPeople', source.taskId, source.repoId, source.url, settled),
    staleTime: 60_000,
    enabled: !!settled,
  })
  return found.data ?? []
}

/** Which pull request a picker belongs to, so typing in it can search the service. */
interface PickerSource {
  taskId: string
  repoId: string
  url: string | null
}

/** A chosen entry: a label in its colour, a person with their picture, a milestone with its due date. */
function Choice({ option, onRemove }: { option: PullRequestPickerOption; onRemove?: () => void }) {
  const color = labelColor(option.color)
  return (
    <span className="inline-flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-(--radius-chip) bg-hover pr-1 pl-2 text-caption">
      {color ? (
        <span aria-hidden="true" className="size-2 flex-none rounded-full" style={{ backgroundColor: color }} />
      ) : option.avatarUrl !== undefined || (!option.dueOn && !option.color) ? (
        <CommentAvatar name={option.label} url={option.avatarUrl} size={16} />
      ) : null}
      <span className="min-w-0 truncate" title={option.detail ?? option.label}>
        {option.label}
      </span>
      {onRemove && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-4!"
          aria-label={t('Remove {0}', { '0': option.label })}
          onClick={onRemove}
        >
          <X size={10} />
        </Button>
      )}
    </span>
  )
}

/**
 * The searchable list that changes one field, opened from `trigger`: a check on each chosen entry, every typed word
 * narrowing the list, and a login or label the list does not hold can still be typed.
 */
function PickerPopover({
  source,
  kind,
  candidates,
  chosen,
  disabled = false,
  open,
  onOpenChange,
  onChange,
  trigger,
  align = 'end',
  statusOf,
}: {
  source: PickerSource
  kind: PullRequestPickerKind
  candidates: PullRequestCandidates
  chosen: string[]
  disabled?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (next: string[]) => void
  trigger: ReactElement
  align?: 'start' | 'end'
  /** How a reviewer stands, drawn on their picture in the list. */
  statusOf?: (value: string) => ReviewerStatus
}) {
  const [query, setQuery] = useState('')
  const text = TEXT[kind]
  const found = usePeopleSearch(source, kind, query)
  const host = useHost()
  const client = useQueryClient()
  const retry = async () =>
    client.setQueryData(
      ipcQueryKeyOn(host.id, 'forge.pullRequestCandidates', source.taskId, source.repoId, source.url),
      await host.invoke('forge.pullRequestCandidates', source.taskId, source.repoId, source.url, true),
    )
  const options = useMemo(
    () => allPickOptions(kind, withFound(candidates, kind, found), chosen),
    [kind, candidates, found, chosen],
  )
  const shown = useMemo(() => filterPickOptions(kind, options, query), [kind, options, query])
  const isChosen = (value: string) => chosen.some((entry) => entry.toLowerCase() === value.toLowerCase())
  const change = (next: boolean) => {
    onOpenChange(next)
    if (!next) setQuery('')
  }
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger disabled={disabled} render={trigger} />
      <PopoverContent align={align} className="w-72 gap-0 p-0">
        <Command className="p-0" label={t(text.title)} shouldFilter={false} loop>
          <CommandInput placeholder={t(text.search)} value={query} onValueChange={setQuery} />
          <ForgeProblemNote
            problem={pickProblem(kind, candidates)}
            recent={peopleFromRecent(kind, candidates)}
            onRetry={retry}
          />
          <CommandList className="max-h-72 px-1 pb-1">
            <CommandEmpty>{t('No matches')}</CommandEmpty>
            <div className="pt-1">
              {shown.map((option) => {
                const on = isChosen(option.value)
                const color = labelColor(option.color)
                return (
                  <CommandItem
                    key={`${option.custom ? 'typed' : 'option'}:${option.value}`}
                    value={`${option.custom ? 'typed' : 'option'}:${option.value}`}
                    data-checked={on}
                    // What a cut row's card shows, without an avatar's own letters.
                    title={[option.label, option.detail].filter(Boolean).join('\n')}
                    className="gap-2 rounded-md px-1.5 py-1 text-sm data-selected:bg-accent data-selected:text-accent-foreground"
                    onSelect={() => {
                      onChange(togglePick(kind, chosen, option.value))
                      if (singlePick(kind)) change(false)
                      else setQuery('')
                    }}
                  >
                    {option.custom ? (
                      <Plus size={13} className="flex-none text-muted-foreground" aria-hidden="true" />
                    ) : color ? (
                      <span
                        aria-hidden="true"
                        className="size-2.5 flex-none rounded-full"
                        style={{ backgroundColor: color }}
                      />
                    ) : kind === 'reviewers' || kind === 'assignees' ? (
                      <ReviewerAvatar
                        name={option.label}
                        url={option.avatarUrl}
                        team={option.team}
                        status={kind === 'reviewers' && on ? statusOf?.(option.value) : undefined}
                        size={18}
                      />
                    ) : null}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <MiddleCut text={option.custom ? t('Add “{0}”', { '0': option.label }) : option.label} />
                      {(option.detail || option.dueOn) && (
                        <span className="truncate text-caption text-muted-foreground">
                          {option.detail ?? t('Due {0}', { '0': new Date(option.dueOn!).toLocaleDateString() })}
                        </span>
                      )}
                    </span>
                    {option.suggested && (
                      <span className="flex-none text-caption text-muted-foreground">{t('Suggested')}</span>
                    )}
                  </CommandItem>
                )
              })}
            </div>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/**
 * One field of a pull request: its choices as removable chips and a searchable list to change them, with a check on
 * each chosen entry. Every typed word narrows the list; a login or label the list does not hold can still be typed.
 */
export function PullRequestPickerField({
  source,
  kind,
  candidates,
  chosen,
  disabled = false,
  open,
  onOpenChange,
  onChange,
}: {
  source: PickerSource
  kind: PullRequestPickerKind
  candidates: PullRequestCandidates
  chosen: string[]
  disabled?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (next: string[]) => void
}) {
  const text = TEXT[kind]
  const byValue = pickedOption(kind, candidates, chosen)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1 text-caption text-muted-foreground">
        <span className="flex-1 font-medium">{t(text.title)}</span>
        <PickerPopover
          source={source}
          kind={kind}
          candidates={candidates}
          chosen={chosen}
          disabled={disabled}
          open={open}
          onOpenChange={onOpenChange}
          onChange={onChange}
          trigger={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('Change {0}', { '0': t(text.title).toLowerCase() })}
              className="size-6 min-h-0 p-0 text-muted-foreground hover:text-foreground"
            >
              <Settings2 size={13} />
            </Button>
          }
        />
      </div>
      {chosen.length ? (
        <div className="flex min-w-0 flex-wrap gap-1">
          {chosen.map((value) => (
            <Choice
              key={value}
              option={byValue(value)}
              onRemove={disabled ? undefined : () => onChange(chosen.filter((entry) => entry !== value))}
            />
          ))}
        </div>
      ) : (
        <span className="text-caption text-muted-foreground">{t(text.none)}</span>
      )}
    </div>
  )
}

/** Finds a chosen value's option, so a chip shows its name, colour or picture; an unknown value names itself. */
function pickedOption(kind: PullRequestPickerKind, candidates: PullRequestCandidates, chosen: string[]) {
  const options = allPickOptions(kind, candidates, chosen)
  return (value: string): PullRequestPickerOption =>
    options.find((option) => option.value.toLowerCase() === value.toLowerCase()) ?? { value, label: value }
}

/** How a reviewer has answered, for the glyph beside their name. */
interface ReviewerVerdicts {
  approved: string[]
  changes: string[]
}

/** How many reviewers, assignees or labels a chip names before it counts the rest. */
const SHOWN_PICKS = 3

/**
 * One field as a chip (reviewers, assignee, labels and milestone are chips): what is chosen, each
 * reviewer with a glyph for how they answered, opening the same list as the field to change it.
 */
function PickerChip({
  source,
  kind,
  candidates,
  chosen,
  verdicts,
  disabled,
  open,
  onOpenChange,
  onChange,
}: {
  source: PickerSource
  kind: PullRequestPickerKind
  candidates: PullRequestCandidates
  chosen: string[]
  verdicts?: ReviewerVerdicts
  disabled: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (next: string[]) => void
}) {
  const text = TEXT[kind]
  const byValue = pickedOption(kind, candidates, chosen)
  const name = (value: string) => <b className="min-w-0 truncate font-medium text-foreground">{byValue(value).label}</b>
  // A dozen names would each shrink to an ellipsis: reviewers show three, the rest are counted, and the tooltip names
  // everyone with where they stand. Whoever asked for changes, then whoever approved, comes first so no verdict hides.
  const allReviewers =
    kind === 'reviewers' ? reviewerRows(chosen, verdicts?.approved ?? [], verdicts?.changes ?? []) : []
  const reviewers = capReviewers(allReviewers)
  const statusOf = (value: string): ReviewerStatus =>
    allReviewers.find((row) => row.value.toLowerCase() === value.toLowerCase())?.status ?? 'pending'
  const shown = chosen.slice(0, SHOWN_PICKS)
  const more = chosen.length - shown.length > 0 && (
    <span className="flex-none text-(--text-3) tabular-nums">+{formatCount(chosen.length - shown.length)}</span>
  )
  const body =
    !allReviewers.length && !chosen.length ? (
      <>
        <Plus size={12} aria-hidden="true" />
        {t(text.title)}
      </>
    ) : kind === 'reviewers' ? (
      <>
        <span className="w-[72px] flex-none pt-0.5 text-caption font-medium text-muted-foreground">
          {t(text.title)}
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5">
          {reviewers.shown.map(({ value, status }) => (
            <span
              key={value}
              className="inline-flex max-w-48 min-w-0 items-center gap-2"
              title={`${byValue(value).label}: ${t(REVIEWER_STATUS_TEXT[status])}`}
            >
              <ReviewerAvatar
                name={byValue(value).label}
                url={byValue(value).avatarUrl}
                team={byValue(value).team}
                status={status}
              />
              <span className="min-w-0 truncate text-control text-foreground">{byValue(value).label}</span>
            </span>
          ))}
          {reviewers.hidden.length > 0 && (
            <span className="rounded-full bg-fill px-2 py-0.5 text-caption font-medium text-muted-foreground tabular-nums">
              {t('+{0}', { 0: formatCount(reviewers.hidden.length) })}
            </span>
          )}
        </span>
      </>
    ) : kind === 'labels' ? (
      <>
        {shown.map((value) => {
          const color = labelColor(byValue(value).color)
          return (
            <span key={value} className="inline-flex min-w-0 items-center gap-1">
              {color && (
                <span aria-hidden="true" className="size-2 flex-none rounded-full" style={{ backgroundColor: color }} />
              )}
              <span className="min-w-0 truncate">{byValue(value).label}</span>
            </span>
          )
        })}
        {more}
      </>
    ) : (
      <>
        {kind === 'assignees' ? <User size={12} aria-hidden="true" /> : <Target size={12} aria-hidden="true" />}
        {shown.map((value) => (
          <span key={value} className="inline-flex min-w-0">
            {name(value)}
          </span>
        ))}
        {more}
      </>
    )
  return (
    <PickerPopover
      source={source}
      kind={kind}
      candidates={candidates}
      chosen={chosen}
      disabled={disabled}
      open={open}
      onOpenChange={onOpenChange}
      onChange={onChange}
      align="start"
      statusOf={kind === 'reviewers' ? statusOf : undefined}
      trigger={
        <Button
          variant="ghost"
          className={
            kind === 'reviewers' && allReviewers.length
              ? 'h-auto min-h-8 w-full justify-start gap-2 rounded-(--radius-s) border-transparent px-2 py-1.5 text-left font-normal whitespace-normal shadow-none hover:bg-hover'
              : cn(CHIP_CLASS, 'max-w-full gap-1.5')
          }
          aria-label={t('Change {0}', { '0': t(text.title).toLowerCase() })}
          title={
            kind === 'reviewers' && allReviewers.length
              ? allReviewers
                  .map((row) => `${byValue(row.value).label}: ${t(REVIEWER_STATUS_TEXT[row.status])}`)
                  .join('\n')
              : chosen.length
                ? `${t(text.title)}: ${chosen.map((value) => byValue(value).label).join(', ')}`
                : undefined
          }
        >
          {body}
        </Button>
      }
    />
  )
}

const KINDS: PullRequestPickerKind[] = ['reviewers', 'assignees', 'labels', 'milestone']

/**
 * A pull request's reviewers, assignees, labels and milestone, each changed in place. A change shows at once and
 * goes out through the same write an agent's card posts; if the service refuses it, the old choice comes back with
 * the reason.
 */
export function PullRequestPeople({
  taskId,
  repoId,
  url,
  canWrite,
  opening,
  onOpened,
  onChanged,
  verdicts,
}: {
  taskId: string
  repoId: string
  url: string
  canWrite: boolean
  /** A field to open at once, as Reviewers… in the menu does. */
  opening: PullRequestPickerKind | null
  onOpened: () => void
  onChanged: () => void
  verdicts?: ReviewerVerdicts
}) {
  const host = useHost()
  const client = useQueryClient()
  const candidates = usePullRequestCandidates(taskId, repoId, url)
  const [pending, setPending] = useState<Partial<Record<PullRequestPickerKind, string[]>>>({})
  const [open, setOpen] = useState<PullRequestPickerKind | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shownOpen = opening ?? open
  if (candidates.isPending)
    return <p className="m-0 text-caption text-muted-foreground">{t('Loading reviewers and labels…')}</p>
  if (candidates.isError)
    return (
      <p className="m-0 text-caption text-muted-foreground">
        {t('Reviewers and labels could not be read: {0}', { '0': errorText(candidates.error) })}
      </p>
    )
  let data = candidates.data
  for (const kind of KINDS) {
    const chosen = pending[kind]
    if (chosen) data = withPick(data, kind, chosen)
  }
  const key = ipcQueryKeyOn(host.id, 'forge.pullRequestCandidates', taskId, repoId, url)
  const change = async (kind: PullRequestPickerKind, next: string[]) => {
    const before = currentPick(kind, data)
    const write: PullRequestWrite | null = pickWrite(kind, before, next)
    if (!write) return
    setError(null)
    setPending((current) => ({ ...current, [kind]: next }))
    try {
      await host.invoke('forge.pullRequestWrite', taskId, repoId, url, write)
      const fresh = await host.invoke('forge.pullRequestCandidates', taskId, repoId, url, true)
      client.setQueryData(key, fresh)
      onChanged()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setPending((current) => {
        const rest = { ...current }
        delete rest[kind]
        return rest
      })
    }
  }
  return (
    <section aria-label={t('Reviewers and labels')} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {/* An empty field is offered only where it can be filled in; read-only, it would only say "none". */}
        {KINDS.filter((kind) => offersPick(kind, data) && (canWrite || currentPick(kind, data).length > 0)).map(
          (kind) => (
            <PickerChip
              key={kind}
              source={{ taskId, repoId, url }}
              kind={kind}
              candidates={data}
              chosen={currentPick(kind, data)}
              verdicts={verdicts}
              disabled={!canWrite}
              open={shownOpen === kind}
              onOpenChange={(next) => {
                if (opening) onOpened()
                setOpen(next ? kind : null)
              }}
              onChange={(next) => void change(kind, next)}
            />
          ),
        )}
      </div>
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {t('That change did not go through: {0}', { '0': error })}
        </p>
      )}
    </section>
  )
}

/** What a new pull request asks for once it is open: the same fields, kept in the dialog until it is created. */
export function NewPullRequestPicks({
  taskId,
  repoId,
  value,
  onChange,
}: {
  taskId: string
  repoId: string
  value: { reviewers: string[]; assignees: string[]; labels: string[]; milestone: string | null }
  onChange: (next: { reviewers: string[]; assignees: string[]; labels: string[]; milestone: string | null }) => void
}) {
  const candidates = usePullRequestCandidates(taskId, repoId, null)
  const [open, setOpen] = useState<PullRequestPickerKind | null>(null)
  // Before the service answers, nothing is offered; a failed read leaves the pull request to be created without them.
  if (!candidates.data) return null
  const data: PullRequestCandidates = { ...candidates.data, current: value }
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-3">
      {KINDS.filter((kind) => offersPick(kind, data)).map((kind) => (
        <PullRequestPickerField
          key={kind}
          source={{ taskId, repoId, url: null }}
          kind={kind}
          candidates={data}
          chosen={currentPick(kind, data)}
          open={open === kind}
          onOpenChange={(next) => setOpen(next ? kind : null)}
          onChange={(next) =>
            onChange(kind === 'milestone' ? { ...value, milestone: next[0] ?? null } : { ...value, [kind]: next })
          }
        />
      ))}
    </div>
  )
}
