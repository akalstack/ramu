import { useCallback, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, Milestone, Plus, Tag, UserPlus, Users, X, type LucideIcon } from '../icons'
import type { PullRequestCandidates, PullRequestPerson, PullRequestWrite } from '@ramu/shared/types'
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
import { font, radius, slopFor, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { CommentAvatar } from './CommentAvatar'
import { ForgeProblemNote } from './ForgeProblemNote'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Card, Divider, Sheet, T, tap, iconRowDivider } from './ui'
import { SheetSlot } from './SheetSlot'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

const TEXT: Record<PullRequestPickerKind, { title: string; search: string; none: string; icon: LucideIcon }> = {
  reviewers: { title: 'Reviewers', search: 'Search people, or type a login', none: 'No reviewers', icon: Users },
  assignees: { title: 'Assignees', search: 'Search people, or type a login', none: 'No one assigned', icon: UserPlus },
  labels: { title: 'Labels', search: 'Search labels, or type a new one', none: 'No labels', icon: Tag },
  milestone: { title: 'Milestone', search: 'Search milestones', none: 'No milestone', icon: Milestone },
}
export const PICKER_KINDS: PullRequestPickerKind[] = ['reviewers', 'assignees', 'labels', 'milestone']

/** The picker's sheet title and search placeholder, so a sheet that shows it one level down names it the same way. */
export const pickerText = (kind: PullRequestPickerKind) => TEXT[kind]

const byValue = (options: readonly PullRequestPickerOption[], value: string): PullRequestPickerOption =>
  options.find((option) => option.value.toLowerCase() === value.toLowerCase()) ?? { value, label: value }

/** A chosen entry as a small chip: a label in its colour, a person with their picture, a milestone by its title. One that only reads shows its whole name. */
export function Choice({
  computerId,
  kind,
  option,
  onRemove,
}: {
  computerId: string
  kind: PullRequestPickerKind
  option: PullRequestPickerOption
  onRemove?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const color = labelColor(option.color)
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        minHeight: 26,
        paddingLeft: space.s,
        paddingRight: onRemove ? 2 : space.s,
        borderRadius: radius.full,
        backgroundColor: c.fill,
        maxWidth: '100%',
      }}
    >
      {color ? (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      ) : kind === 'reviewers' || kind === 'assignees' ? (
        <CommentAvatar computerId={computerId} name={option.label} url={option.avatarUrl} size={16} />
      ) : null}
      <T size={font.caption} numberOfLines={onRemove ? 1 : undefined} style={{ flexShrink: 1 }}>
        {option.label}
      </T>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={say('Remove {0}', { 0: option.label })}
          hitSlop={slopFor(22)}
          onPress={() => {
            tap()
            onRemove()
          }}
          style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}
        >
          <X size={12} color={c.text2} />
        </Pressable>
      ) : null}
    </View>
  )
}

/** How long typing rests before the service is searched, so each keystroke does not cost a request. */
const SEARCH_DELAY_MS = 300

/**
 * People the service finds for what is typed in a reviewer or assignee picker, beyond the first page it listed; none
 * until two letters are typed and typing pauses.
 */
function usePeopleSearch(source: PickerSource, kind: PullRequestPickerKind, query: string) {
  const { invoke } = useStore()
  const [found, setFound] = useState<{ query: string; people: PullRequestPerson[] }>({ query: '', people: [] })
  const typed = searchesPeople(kind, query) ? query.trim().replace(/^@/, '') : ''
  const { computerId, taskId, repoId, url } = source
  useEffect(() => {
    if (!typed) return
    let live = true
    const timer = setTimeout(() => {
      invoke(computerId, 'forge.pullRequestPeople', taskId, repoId, url, typed).then(
        (people) => {
          if (live) setFound({ query: typed, people })
        },
        // A failed search leaves the listed people and the typed login to choose from.
        () => undefined,
      )
    }, SEARCH_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [invoke, computerId, taskId, repoId, url, typed])
  return typed && found.query === typed ? found.people : []
}

/** Which pull request a picker belongs to, so typing in it can search the service. */
export interface PickerSource {
  computerId: string
  taskId: string
  repoId: string
  url: string | null
}

/**
 * The list a picker shows: the choices as removable chips, then every option matching the search with a check on the
 * chosen ones. A login or label the service did not list can still be typed and added.
 */
export function PickerOptions({
  source,
  kind,
  candidates,
  chosen,
  query,
  onChange,
  onPicked,
  onRetry,
}: {
  source: PickerSource
  kind: PullRequestPickerKind
  candidates: PullRequestCandidates
  chosen: string[]
  query: string
  onChange: (next: string[]) => void
  /** After a milestone is picked: one choice, so the picker is done. */
  onPicked?: () => void
  /** Reads the lists again past the host's cache, for a list that failed to arrive. */
  onRetry?: () => Promise<unknown>
}) {
  const say = useSay()
  const { c } = useTheme()
  const { computerId } = source
  const found = usePeopleSearch(source, kind, query)
  const options = allPickOptions(kind, withFound(candidates, kind, found), chosen)
  const shown = filterPickOptions(kind, options, query)
  const isChosen = (value: string) => chosen.some((entry) => entry.toLowerCase() === value.toLowerCase())
  return (
    <>
      <ForgeProblemNote
        problem={pickProblem(kind, candidates)}
        recent={peopleFromRecent(kind, candidates)}
        onRetry={onRetry}
      />
      {chosen.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingHorizontal: space.l }}>
          {chosen.map((value) => (
            <Choice
              key={value}
              computerId={computerId}
              kind={kind}
              option={byValue(options, value)}
              onRemove={() => onChange(chosen.filter((entry) => entry !== value))}
            />
          ))}
        </View>
      ) : null}
      {shown.length ? (
        <SheetGroup>
          {shown.map((option) => {
            const color = labelColor(option.color)
            return (
              <SheetOption
                key={`${option.custom ? 'typed' : 'option'}:${option.value}`}
                icon={option.custom ? Plus : undefined}
                title={option.custom ? say('Add “{0}”', { 0: option.label }) : option.label}
                help={
                  option.detail ??
                  (option.dueOn
                    ? say('Due {0}', { 0: new Date(option.dueOn).toLocaleDateString() })
                    : option.suggested
                      ? say('Suggested')
                      : undefined)
                }
                selected={isChosen(option.value)}
                leading={
                  color ? (
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
                  ) : kind === 'reviewers' || kind === 'assignees' ? (
                    <CommentAvatar computerId={computerId} name={option.label} url={option.avatarUrl} size={28} />
                  ) : undefined
                }
                onPress={() => {
                  onChange(togglePick(kind, chosen, option.value))
                  if (singlePick(kind)) onPicked?.()
                }}
              />
            )
          })}
        </SheetGroup>
      ) : (
        <T tone="text2" style={{ paddingHorizontal: space.l, paddingVertical: space.m, color: c.text2 }}>
          {say('No matches')}
        </T>
      )}
    </>
  )
}

/** One field as a row: its name, its choices as chips (or that there are none), and a chevron when it can change. */
/** Past `PickerRow`'s 17pt icon. */
export const PICKER_ROW_DIVIDER = iconRowDivider(17)

export function PickerRow({
  computerId,
  kind,
  candidates,
  disabled,
  onPress,
}: {
  computerId: string
  kind: PullRequestPickerKind
  candidates: PullRequestCandidates
  disabled?: boolean
  onPress: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const text = TEXT[kind]
  const chosen = currentPick(kind, candidates)
  const options = allPickOptions(kind, candidates, chosen)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${say(text.title)}: ${chosen.length ? chosen.map((value) => byValue(options, value).label).join(', ') : say(text.none)}`}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        minHeight: 48,
        paddingHorizontal: space.l,
        paddingVertical: space.s,
        backgroundColor: pressed ? c.pressed : 'transparent',
      })}
    >
      <text.icon size={17} color={c.text2} />
      <View style={{ flex: 1, gap: space.xs }}>
        <T size={font.caption} tone="text2" weight="600">
          {say(text.title)}
        </T>
        {chosen.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {chosen.map((value) => (
              <Choice key={value} computerId={computerId} kind={kind} option={byValue(options, value)} />
            ))}
          </View>
        ) : (
          <T size={font.control} tone="text3">
            {say(text.none)}
          </T>
        )}
      </View>
      {disabled ? null : <ChevronRight size={16} color={c.text2} />}
    </Pressable>
  )
}

/** The service's people, labels and milestones for a pull request (`url` null for one not opened yet). */
export function usePullRequestCandidates(computerId: string, taskId: string, repoId: string, url: string | null) {
  const { invoke } = useStore()
  const [candidates, setCandidates] = useState<PullRequestCandidates | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(
    (force: boolean) =>
      invoke(computerId, 'forge.pullRequestCandidates', taskId, repoId, url, force).then(
        (value) => {
          setCandidates(value)
          setError(null)
          return value
        },
        (e: unknown) => {
          setError(message(e))
          return null
        },
      ),
    [invoke, computerId, taskId, repoId, url],
  )
  useEffect(() => {
    if (computerId && taskId) void read(false)
  }, [read, computerId, taskId])
  return { candidates, setCandidates, error, read }
}

/**
 * A pull request's reviewers, assignees, labels and milestone, each a row that opens a searchable sheet. A change
 * shows at once and goes out through the same write an agent's card posts; a refusal brings the old choice back
 * with the reason.
 */
export function PullRequestPeopleCard({
  computerId,
  taskId,
  repoId,
  url,
  canWrite,
  opening,
  onOpened,
  onChanged,
}: {
  computerId: string
  taskId: string
  repoId: string
  url: string
  canWrite: boolean
  /** A field to open at once, as Reviewers… in the menu does. */
  opening: PullRequestPickerKind | null
  onOpened: () => void
  onChanged: () => void
}) {
  const say = useSay()
  const { invoke } = useStore()
  const {
    candidates,
    setCandidates,
    error: readError,
    read,
  } = usePullRequestCandidates(computerId, taskId, repoId, url)
  const [pending, setPending] = useState<Partial<Record<PullRequestPickerKind, string[]>>>({})
  const [picking, setPicking] = useState<PullRequestPickerKind | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!opening) return
    setPicking(opening)
    onOpened()
  }, [opening, onOpened])
  if (!candidates)
    return readError ? (
      <T size={font.caption} tone="text2">
        {say('Reviewers and labels could not be read: {0}', { 0: readError })}
      </T>
    ) : null
  let data = candidates
  for (const kind of PICKER_KINDS) {
    const chosen = pending[kind]
    if (chosen) data = withPick(data, kind, chosen)
  }
  const kinds = PICKER_KINDS.filter((kind) => offersPick(kind, data))
  const change = async (kind: PullRequestPickerKind, next: string[]) => {
    const write: PullRequestWrite | null = pickWrite(kind, currentPick(kind, data), next)
    if (!write) return
    setError(null)
    setPending((current) => ({ ...current, [kind]: next }))
    try {
      await invoke(computerId, 'forge.pullRequestWrite', taskId, repoId, url, write)
      const fresh = await read(true)
      if (fresh) setCandidates(fresh)
      onChanged()
    } catch (e) {
      setError(message(e))
    } finally {
      setPending((current) => {
        const rest = { ...current }
        delete rest[kind]
        return rest
      })
    }
  }
  const close = () => {
    setPicking(null)
    setQuery('')
  }
  return (
    <View style={{ gap: space.s }}>
      <Card>
        {kinds.map((kind, index) => (
          <View key={kind}>
            {index ? <Divider {...PICKER_ROW_DIVIDER} /> : null}
            <PickerRow
              computerId={computerId}
              kind={kind}
              candidates={data}
              disabled={!canWrite}
              onPress={() => setPicking(kind)}
            />
          </View>
        ))}
      </Card>
      {error ? (
        <T size={font.caption} tone="bad" accessibilityRole="alert">
          {say('That change did not go through: {0}', { 0: error })}
        </T>
      ) : null}
      <SheetSlot>
        {picking ? (
          <Sheet
            open
            onClose={close}
            title={say(TEXT[picking].title)}
            search={{ value: query, onChangeText: setQuery, placeholder: say(TEXT[picking].search) }}
          >
            <PickerOptions
              source={{ computerId, taskId, repoId, url }}
              kind={picking}
              candidates={data}
              chosen={currentPick(picking, data)}
              query={query}
              onChange={(next) => void change(picking, next)}
              onPicked={close}
              onRetry={() => read(true)}
            />
          </Sheet>
        ) : null}
      </SheetSlot>
    </View>
  )
}
