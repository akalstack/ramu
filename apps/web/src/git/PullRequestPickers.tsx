import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Plus, Settings2, X } from '@/icons'
import { cn } from 'cn'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Button } from '@/components/desktop-button'
import type { PullRequestCandidates, PullRequestWrite } from '@ramu/shared/types'
import {
  allPickOptions,
  currentPick,
  filterPickOptions,
  labelColor,
  offersPick,
  pickWrite,
  singlePick,
  searchesPeople,
  togglePick,
  withFound,
  withPick,
  type PullRequestPickerKind,
  type PullRequestPickerOption,
} from '@ramu/shared/pullRequestPickers'
import { t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { CommentAvatar } from './CommentAvatar'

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
          title={t('Remove {0}', { '0': option.label })}
          onClick={onRemove}
        >
          <X size={10} />
        </Button>
      )}
    </span>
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
  const [query, setQuery] = useState('')
  const text = TEXT[kind]
  const found = usePeopleSearch(source, kind, query)
  const options = useMemo(
    () => allPickOptions(kind, withFound(candidates, kind, found), chosen),
    [kind, candidates, found, chosen],
  )
  const shown = useMemo(() => filterPickOptions(kind, options, query), [kind, options, query])
  const byValue = (value: string) =>
    options.find((option) => option.value.toLowerCase() === value.toLowerCase()) ?? { value, label: value }
  const isChosen = (value: string) => chosen.some((entry) => entry.toLowerCase() === value.toLowerCase())
  const change = (next: boolean) => {
    onOpenChange(next)
    if (!next) setQuery('')
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1 text-caption text-muted-foreground">
        <span className="flex-1 font-medium">{t(text.title)}</span>
        <Popover open={open} onOpenChange={change}>
          <PopoverTrigger
            disabled={disabled}
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('Change {0}', { '0': t(text.title).toLowerCase() })}
                title={t('Change {0}', { '0': t(text.title).toLowerCase() })}
                className="size-6 min-h-0 p-0 text-muted-foreground hover:text-foreground"
              />
            }
          >
            <Settings2 size={13} />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 gap-0 p-0">
            <Command className="p-0" label={t(text.title)} shouldFilter={false} loop>
              <CommandInput placeholder={t(text.search)} value={query} onValueChange={setQuery} />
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
                        className="gap-2 rounded-md px-1.5 py-1 text-sm data-selected:bg-accent data-selected:text-accent-foreground"
                        onSelect={() => {
                          onChange(togglePick(kind, chosen, option.value))
                          if (singlePick(kind)) change(false)
                          else setQuery('')
                        }}
                      >
                        <Check size={13} className={cn('flex-none', !on && 'invisible')} aria-hidden="true" />
                        {option.custom ? (
                          <Plus size={13} className="flex-none text-muted-foreground" aria-hidden="true" />
                        ) : color ? (
                          <span
                            aria-hidden="true"
                            className="size-2.5 flex-none rounded-full"
                            style={{ backgroundColor: color }}
                          />
                        ) : kind === 'reviewers' || kind === 'assignees' ? (
                          <CommentAvatar name={option.label} url={option.avatarUrl} size={18} />
                        ) : null}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">
                            {option.custom ? t('Add “{0}”', { '0': option.label }) : option.label}
                          </span>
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
}: {
  taskId: string
  repoId: string
  url: string
  canWrite: boolean
  /** A field to open at once, as Reviewers… in the menu does. */
  opening: PullRequestPickerKind | null
  onOpened: () => void
  onChanged: () => void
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-6 gap-y-3">
        {KINDS.filter((kind) => offersPick(kind, data)).map((kind) => (
          <PullRequestPickerField
            key={kind}
            source={{ taskId, repoId, url }}
            kind={kind}
            candidates={data}
            chosen={currentPick(kind, data)}
            disabled={!canWrite}
            open={shownOpen === kind}
            onOpenChange={(next) => {
              if (opening) onOpened()
              setOpen(next ? kind : null)
            }}
            onChange={(next) => void change(kind, next)}
          />
        ))}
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
