// Free up space on the phone: the same groups, checks and wording as the desktop's, from the same shared rules.
import { useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { memorySize } from '@ramu/shared/resources'
import {
  checkedItems,
  storageDisks,
  type FreeChoice,
  type StorageItem,
  type StorageSnapshot,
} from '@ramu/shared/storage'
import {
  chosenCount,
  chosenSize,
  diskLabel,
  FREE_GROUP,
  foldRows,
  freeable,
  freeGroups,
  freeRequest,
  groupCheck,
  itemName,
  keepRows,
  leftOut,
  listedDisks,
  looseState,
  removeText,
  rowDisks,
  setChecked,
  staying,
  toggleGroup,
  type FreeRequest,
  type FreeRow,
} from '@ramu/shared/freeSpace'
import { Check, ChevronRight } from '../icons'
import { useSay } from '../i18n'
import { unknownCall } from '../runtime/mediaCopy'
import { showable, watchStorage } from '../runtime/storageFree'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { Spinner } from './Spinner'
import { Button, Chip, T, tap } from './ui'

/** Tall enough to tap without aiming, also with a row above and below. */
const TOUCH = 44

/**
 * What can be removed on a host, one row a thread, the safe ones checked. A group's checkbox takes everything in it but
 * what may be the only copy of something. Shows the last figures at once and measures again behind them when old; the
 * host checks each item again before it removes it.
 */
export function FreeSpace({
  hostId,
  held,
  onFree,
}: {
  hostId: string
  held?: StorageSnapshot
  onFree: (request: FreeRequest) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  // With the figures goes the order their rows are in, which newer figures keep.
  const [shown, setShown] = useState(() => {
    const snapshot = showable(held)
    return snapshot ? { snapshot, order: rowOrder(snapshot, []) } : null
  })
  const [choice, setChoice] = useState<FreeChoice>({ unchecked: [], checked: [] })
  const [open, setOpen] = useState<readonly string[]>([])
  const [problem, setProblem] = useState('')
  const [disk, setDisk] = useState('')
  useEffect(
    () =>
      watchStorage(
        (method) => store.invoke(hostId, method),
        !!showable(held),
        (snapshot) => {
          setProblem('')
          setShown((current) => ({ snapshot, order: rowOrder(snapshot, current?.order ?? []) }))
        },
        (reason) =>
          setProblem(
            unknownCall(reason)
              ? say('Update Ramu on that computer to free up space.')
              : reason instanceof Error
                ? reason.message
                : String(reason),
          ),
      ),
    [hostId, store.invoke], // eslint-disable-line react-hooks/exhaustive-deps -- `held` only seeds the first draw, and `invoke` is the only part of the store read here
  )
  const measured = shown?.snapshot
  if (!measured?.measuredAt) {
    // A host whose measurement failed answers with no figures.
    const failure = problem || (measured ? say('This host cannot measure its disk use.') : '')
    return failure ? (
      <T tone="bad" style={{ paddingHorizontal: space.l, paddingBottom: space.l }} accessibilityLiveRegion="polite">
        {failure}
      </T>
    ) : (
      <View style={{ alignItems: 'center', gap: space.s, padding: space.l }}>
        <Spinner />
        <T tone="text2" accessibilityLiveRegion="polite">
          {say('Measuring…')}
        </T>
      </View>
    )
  }
  const disks = storageDisks(measured)
  const filters = listedDisks(measured.items, disks)
  // Only what is listed is removed, so choosing a disk also keeps what is checked on another.
  const only = filters.length > 1 ? filters.find((entry) => entry.id === disk) : undefined
  const items = only ? measured.items.filter((item) => item.disk === only.id) : measured.items
  const candidates = freeable(items)
  const groups = freeGroups(items)
  const chosen = checkedItems(candidates, choice)
  const size = chosenSize(candidates, chosen, say)
  const removing = removeText(candidates, chosen, disks, say)
  const count = chosenCount(groups, chosen)
  const rest = staying(
    items,
    (only ? [only] : disks).reduce((sum, entry) => sum + entry.ramuBytes, 0),
  )
  const toggleOpen = (key: string) => {
    tap()
    setOpen((current) => (current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]))
  }
  const press = (members: readonly StorageItem[]) => {
    tap()
    setChoice(
      members.length > 1
        ? toggleGroup(candidates, choice, members)
        : setChecked(candidates, choice, [members[0]!.id], !chosen.includes(members[0]!.id)),
    )
  }
  const remove = () => {
    const request = freeRequest(candidates, chosen, !!measured.checksOnFree)
    if (!request.asking) return onFree(request)
    Alert.alert(
      count === 1 ? say('Remove 1 thing, {0}?', { 0: size }) : say('Remove {0} things, {1}?', { 0: count, 1: size }),
      [
        say('This can’t be undone.'),
        ...(request.unsaved === 1
          ? [say('The changes of 1 worktree that is not pushed are kept in Git.')]
          : request.unsaved
            ? [say('The changes of {0} worktrees that are not pushed are kept in Git.', { 0: request.unsaved })]
            : []),
        ...(request.trashed ? [say('Leftover project folders go to Ramu’s trash instead.')] : []),
      ].join(' '),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: removing,
          style: 'destructive',
          onPress: () => onFree(request),
        },
      ],
    )
  }
  const noteOf = (item: StorageItem) => {
    const why = leftOut(item)
    if (why) return { text: say(why.text, why.values), need: item.removable }
    const state = looseState(item)
    if (state) return { text: say(state.text), need: false }
    return item.goesAt
      ? {
          text: say('Goes on {0}', {
            0: new Date(item.goesAt).toLocaleDateString([], { day: 'numeric', month: 'short' }),
          }),
          need: false,
        }
      : null
  }
  const line = (
    key: string,
    label: string,
    members: readonly StorageItem[],
    size: number,
    options: { second?: { text: string; need: boolean } | null; opens?: string; heading?: boolean; indent?: boolean },
  ) => {
    const check = groupCheck(members, chosen)
    const group = members.length > 1 || !!options.heading
    const state = group ? check.state : chosen.includes(members[0]!.id) ? 'all' : 'none'
    const disabled = group ? !check.takes.length && check.state === 'none' : !members[0]!.removable
    const opened = !!options.opens && open.includes(options.opens)
    const words = (
      <View style={{ flex: 1, gap: 1 }}>
        <T
          size={options.heading ? font.caption : font.control}
          weight={options.heading ? '600' : '400'}
          tone={options.heading ? 'text2' : 'text'}
          numberOfLines={options.heading ? undefined : 2}
        >
          {label}
        </T>
        {options.second ? (
          <T size={font.caption} tone={options.second.need ? 'need' : 'text2'}>
            {options.second.text}
          </T>
        ) : null}
      </View>
    )
    return (
      <View
        key={key}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, paddingLeft: options.indent ? 28 : 0 }}
      >
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={[
            group ? say('Everything in {0}', { 0: label }) : label,
            ...(options.second ? [options.second.text] : []),
            memorySize(size),
          ].join(', ')}
          accessibilityState={{ checked: state === 'some' ? 'mixed' : state === 'all', disabled }}
          disabled={disabled}
          onPress={() => press(members)}
          style={{
            flex: options.opens ? 0 : 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s + 2,
            minHeight: TOUCH,
            minWidth: 34,
          }}
        >
          <View
            style={{
              width: 20,
              height: 20,
              borderRadius: 5,
              borderWidth: 1.5,
              borderColor: state === 'none' ? c.line : c.primary,
              backgroundColor: state === 'all' ? c.primary : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: disabled ? 0.5 : 1,
            }}
          >
            {state === 'all' ? <Check size={13} color={c.primaryInk} strokeWidth={2.5} /> : null}
            {state === 'some' ? (
              <View style={{ width: 10, height: 2.5, borderRadius: 1, backgroundColor: c.primary }} />
            ) : null}
          </View>
          {options.opens ? null : words}
        </Pressable>
        {options.opens ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: opened }}
            onPress={() => toggleOpen(options.opens!)}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: TOUCH }}
          >
            {words}
            <ChevronRight size={13} color={c.text3} style={{ transform: [{ rotate: opened ? '90deg' : '0deg' }] }} />
          </Pressable>
        ) : null}
        <T size={font.caption} tone="text2" style={{ paddingLeft: space.s, fontVariant: ['tabular-nums'] }}>
          {memorySize(size)}
        </T>
      </View>
    )
  }
  const left = (count: number) => (count ? [say('{0} left out', { 0: count })] : [])
  const rowView = (group: string, row: FreeRow) => {
    const title = row.copy ? say(row.title) : row.title
    const several = row.items.length > 1
    const key = `${group}:${row.key}`
    const kept = left(groupCheck(row.items, chosen).left)
    const note = several ? null : noteOf(row.items[0]!)
    const second = [
      ...(several ? kept : note ? [note.text] : []),
      ...(several && row.items.some((item) => item.goesAt)
        ? [say('Each goes by itself a week or more after its thread finished')]
        : []),
      row.branch,
      only ? '' : rowDisks(row, disks, say),
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <View key={key}>
        {line(key, title, row.items, row.bytes, {
          second: second ? { text: second, need: several ? kept.length > 0 : !!note?.need } : null,
          ...(several ? { opens: key } : {}),
        })}
        {several && open.includes(key)
          ? row.items.map((item) => {
              const name = itemName(item, row)
              return line(item.id, name.copy ? say(name.title) : name.title, [item], item.bytes, {
                second: noteOf(item),
                indent: true,
              })
            })
          : null}
      </View>
    )
  }
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.s }}>
      {problem ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
          {problem}
        </T>
      ) : null}
      {filters.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          <Chip label={say('All disks')} selected={!only} onPress={() => setDisk('')} />
          {filters.map((entry) => (
            <Chip
              key={entry.id}
              label={diskLabel(entry, say)}
              selected={only?.id === entry.id}
              onPress={() => setDisk(entry.id)}
            />
          ))}
        </View>
      ) : null}
      {groups.map((group) => {
        const rows = keepRows(
          shown!.order,
          group.rows.map((row) => ({ ...row })),
        )
        const { shown: first, more } = foldRows(rows)
        const members = rows.flatMap((row) => row.items)
        const copy = FREE_GROUP[group.key]
        const fold = `more:${group.key}`
        const opened = open.includes(fold)
        return (
          <View key={group.key}>
            {line(`group:${group.key}`, `${say(copy.title)} · ${rows.length}`, members, group.bytes, {
              heading: true,
              second: {
                text: [say(copy.line), ...left(groupCheck(members, chosen).left)].join(' '),
                need: false,
              },
            })}
            {[...first, ...(opened ? more : [])].map((row) => rowView(group.key, row))}
            {more.length ? (
              <Button
                kind="link"
                size="sm"
                title={
                  opened
                    ? say('Show less')
                    : say('Show {0} more · {1}', {
                        0: more.length,
                        1: memorySize(more.reduce((sum, row) => sum + row.bytes, 0)),
                      })
                }
                onPress={() => toggleOpen(fold)}
              />
            ) : null}
          </View>
        )
      })}
      {groups.length ? null : <T tone="text2">{say('Nothing Ramu can remove right now.')}</T>}
      {rest.map((row) => (
        <View key={row.text} style={{ flexDirection: 'row', gap: space.s }}>
          <T size={font.caption} tone="text2" style={{ flex: 1 }}>
            {say(row.text)}
          </T>
          <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
            {memorySize(row.bytes)}
          </T>
        </View>
      ))}
      {groups.length ? (
        <Button
          kind="destructive"
          size="lg"
          title={chosen.length ? `${removing} · ${say('{0} checked', { 0: count })}` : say('Nothing checked')}
          disabled={!chosen.length}
          onPress={remove}
        />
      ) : null}
    </View>
  )
}

const rowOrder = (snapshot: StorageSnapshot, order: readonly string[]) =>
  keepRows(
    order,
    freeGroups(snapshot.items).flatMap((group) => group.rows),
  ).map((row) => row.key)
