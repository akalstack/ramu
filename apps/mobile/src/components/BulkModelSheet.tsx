import { chatRuns } from '../runtime/chatSettings'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import {
  buildBulkUndoItems,
  bulkModelChoiceFromSettings,
  bulkSkipReasonText,
  classifyBulkConfigureError,
  collectChatScopeTasks,
  coveredBulkSelection,
  executeBulkModelChange,
  mergeBulkModelChoice,
  planBulkRows,
  previewBulkModelItem,
  sameBulkModelChoice,
  summarizeBulkModelResults,
  type BulkLoginMove,
  type BulkModelChoice,
  type BulkModelExecutionItem,
  type BulkModelItemResult,
  type BulkModelScope,
} from '@ramu/shared/chat/bulkModelChange'
import { shortHostName } from '@ramu/shared/hostLabel'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import { effortName, providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import { DEFAULT_AGENT_SETTINGS, type ParkedThread, type ReasoningEffort } from '@ramu/shared/types'
import { Check, ChevronRight, CircleAlert, CircleCheck, Clock3, RotateCcw } from '../icons'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { withOptions } from '../runtime/modelPick'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { AccountRow, AccountRows } from './AccountRows'
import { ModelChip, type ModelChoice } from './Composer'
import { ProviderIcon } from './Logos'
import { SheetGroup } from './SheetOptions'
import { Button, Pill, Row, Segmented, Sheet, SheetScrollView, T, tap } from './ui'

export type BulkModelSheetTarget =
  /** `move` opens with only those threads ticked and set to the chat's login. */
  { kind: 'chat'; chat: Chat; move?: BulkLoginMove } | { kind: 'selection'; chats: Chat[] }

/** What a thread runs now as the composer's model choice: its live settings, else its parked start's, else its row. */
function currentModelChoice(chat: Chat | undefined, parked?: ParkedThread): ModelChoice {
  const settings = chatRuns(chat, parked)
  return {
    provider: settings?.provider ?? DEFAULT_AGENT_SETTINGS.provider,
    model: settings?.model ?? DEFAULT_AGENT_SETTINGS.model,
    effort: settings?.effort ?? DEFAULT_AGENT_SETTINGS.effort ?? '',
    settings: {
      access: settings?.access ?? DEFAULT_AGENT_SETTINGS.access,
      autoFallback: settings?.autoFallback ?? DEFAULT_AGENT_SETTINGS.autoFallback,
      serviceTier: settings?.serviceTier ?? 'standard',
      ...(settings?.accountId ? { accountId: settings.accountId } : {}),
    },
  }
}

function toBulkModelChoice(choice: ModelChoice): BulkModelChoice {
  return {
    provider: choice.provider,
    model: choice.model,
    effort: (choice.effort || null) as ReasoningEffort | null,
    ...(choice.settings?.accountId ? { accountId: choice.settings.accountId } : {}),
    serviceTier: choice.settings?.serviceTier ?? 'standard',
  }
}

/** A row's own choice with the model, effort and login of `pick`; its access and fallback stay its own. */
function withPick(row: ModelChoice, pick: ModelChoice): ModelChoice {
  const { accountId: _own, ...settings } = row.settings ?? {
    access: DEFAULT_AGENT_SETTINGS.access,
    autoFallback: DEFAULT_AGENT_SETTINGS.autoFallback,
  }
  return {
    provider: pick.provider,
    model: pick.model,
    effort: pick.effort,
    settings: {
      ...settings,
      serviceTier: pick.settings?.serviceTier ?? 'standard',
      ...(pick.settings?.accountId ? { accountId: pick.settings.accountId } : {}),
    },
  }
}

function stateWord(chat: Chat, online: boolean, hasParked: boolean, say: (key: string) => string): string {
  if (!online) return say('Offline')
  if (chat.status === 'archived') return say('Archived')
  const state = chat.executionState ?? chat.status
  if (state === 'running' || state === 'starting') return say('Running')
  if (state === 'needs-input') return say('Needs you')
  if (state === 'failed') return say('Failed')
  if (hasParked) return say('Waiting')
  if (chat.doneAt) return say('Done')
  return say('Idle')
}

type Say = (key: string, values?: Record<string, string | number>) => string

function countsLine(
  prefix: 'preview' | 'result',
  counts: { applied: number; deferred: number; unchanged: number; skipped: number },
  say: Say,
): string {
  const parts = [
    counts.applied === 0
      ? say(prefix === 'preview' ? 'Nothing to change' : 'No items changed')
      : prefix === 'preview'
        ? counts.applied === 1
          ? say('Will change 1 item')
          : say('Will change {0} items', { 0: counts.applied })
        : counts.applied === 1
          ? say('Applied to 1 item')
          : say('Applied to {0} items', { 0: counts.applied }),
  ]
  if (counts.deferred) parts.push(say('{0} on next turn', { 0: counts.deferred }))
  if (counts.unchanged) parts.push(say('{0} no change', { 0: counts.unchanged }))
  if (counts.skipped) parts.push(say('{0} skipped', { 0: counts.skipped }))
  return parts.join(' · ')
}

/**
 * Changes the model, effort and login of a chat and the threads under it, or of the threads picked on the Threads tab.
 * Each row has its own picker starting from what that item runs now, since an agent may have started each thread on a
 * different model and login; "Set all to" fills the ticked rows at once. Only rows whose choice changed are sent.
 * Running threads switch from their next turn, rows that cannot take their choice say why, and Undo restores each
 * item's previous model and login. Settings defaults for new threads are never touched.
 */
export function BulkModelSheet({
  target,
  open,
  onClose,
}: {
  target: BulkModelSheetTarget | null
  open: boolean
  onClose: () => void
}) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()

  const firstChat = target?.kind === 'chat' ? target.chat : target?.chats[0]
  const primaryHostId = firstChat?.computerId ?? store.selected

  const [scope, setScope] = useState<BulkModelScope>('chat-and-threads')
  const [setAll, setSetAll] = useState<ModelChoice>(() => currentModelChoice(firstChat))
  const [rowTargets, setRowTargets] = useState<Map<string, ModelChoice>>(() => new Map())
  /** Whose picker is open: the "Set all to" choice, or one row's key. */
  const [editing, setEditing] = useState<string | null>(null)
  const [pickingAccount, setPickingAccount] = useState(false)
  /** Rows ticked or unticked by hand, against how the sheet opened them. */
  const [flipped, setFlipped] = useState<Set<string>>(() => new Set())
  const [parkedByChat, setParkedByChat] = useState<Map<string, ParkedThread>>(() => new Map())
  const [applying, setApplying] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [results, setResults] = useState<BulkModelItemResult[] | null>(null)
  const [undoResults, setUndoResults] = useState<BulkModelItemResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const wasOpen = useRef(false)

  const move = target?.kind === 'chat' ? target.move : undefined
  const opensTicked = useCallback(
    (key: string) => !move || move.taskIds.some((taskId) => `${primaryHostId}:${taskId}` === key),
    [move, primaryHostId],
  )

  // Each opening starts from what the items run now.
  useEffect(() => {
    if (open && !wasOpen.current) {
      setScope('chat-and-threads')
      setSetAll(currentModelChoice(firstChat))
      setRowTargets(
        new Map(
          (move?.taskIds ?? []).flatMap((taskId) => {
            const chat = store.chats.find((entry) => entry.computerId === primaryHostId && entry.taskId === taskId)
            if (!chat) return []
            const current = currentModelChoice(chat)
            return [[`${primaryHostId}:${taskId}`, withOptions(current, { accountId: move!.accountId })] as const]
          }),
        ),
      )
      setEditing(null)
      setPickingAccount(false)
      setFlipped(new Set())
      setResults(null)
      setUndoResults(null)
      setError(null)
    }
    wasOpen.current = open
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on open transition
  }, [open])

  // Picked threads that are done are left out; a line under the intro says how many.
  const selection = useMemo(
    () => (target?.kind === 'selection' ? coveredBulkSelection(target.chats, (chat) => chat) : null),
    [target],
  )

  const scopedItems = useMemo(() => {
    if (!target) return []
    if (selection)
      return selection.items.map((chat) => ({ task: chat, hostId: chat.computerId, taskId: chat.taskId, depth: 0 }))
    if (target.kind !== 'chat') return []
    const allChats = store.chats.some((entry) => entry.id === target.chat.id)
      ? store.chats
      : [target.chat, ...store.chats]
    return collectChatScopeTasks(
      target.chat,
      allChats,
      (entry) => entry.computerId,
      scope,
      (entry) => entry.taskId,
    )
  }, [target, selection, store.chats, scope])

  const noSessionKey = useMemo(
    () =>
      scopedItems
        .filter((item) => !item.task.sessionId && store.isOnline(item.hostId))
        .map((item) => `${item.hostId}:${item.taskId}`)
        .join('\n'),
    [scopedItems, store],
  )

  // A thread without a session may be a parked start, whose starting settings can change too.
  useEffect(() => {
    if (!open || !noSessionKey) {
      setParkedByChat(new Map())
      return
    }
    let alive = true
    const missing = scopedItems.filter((item) => !item.task.sessionId && store.isOnline(item.hostId))
    void Promise.all(
      missing.map(async (item) => {
        const parked = await store.invoke(item.hostId, 'threads.parked', item.taskId).catch(() => null)
        return parked ? ([item.task.id, parked] as const) : null
      }),
    ).then((entries) => {
      if (!alive) return
      setParkedByChat(new Map(entries.filter((entry): entry is readonly [string, ParkedThread] => !!entry)))
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by open and noSessionKey
  }, [open, noSessionKey])

  const labelAccount = useAccountLabel(primaryHostId, 'mention')
  const describe = (choice: ModelChoice, hostId: string): string => {
    const found = store.catalogs[hostId]
      ?.flatMap((catalog) => catalog.models)
      .find(
        (entry) =>
          entry.provider === choice.provider && (entry.id === choice.model || (!choice.model && entry.isDefault)),
      )
    const name = found ? modelLabel(found).name : choice.model || providerName(choice.provider)
    const effort = choice.effort || found?.defaultEffort || ''
    const login = labelAccount(
      choice.provider,
      choice.settings?.accountId,
      undefined,
      store.appPreferences[hostId]?.providerBinaries,
    )
    return [name, effort ? say(effortName(effort)) : '', login].filter(Boolean).join(' · ')
  }

  const rows = useMemo(
    () =>
      scopedItems.map((item) => {
        const chat = item.task
        const key = `${item.hostId}:${item.taskId}`
        const host = store.computers.find((entry) => entry.id === item.hostId)
        const online = store.isOnline(item.hostId)
        const viewOnly = host?.access === 'viewer'
        const parked = parkedByChat.get(chat.id)
        const started = Boolean(chat.sessionId || parked)
        const current = currentModelChoice(chat, parked)
        const choice = rowTargets.get(key) ?? current
        const preview = previewBulkModelItem({
          hostOnline: online,
          viewOnly,
          archived: chat.status === 'archived',
          hasTarget: started,
          state: chat.executionState ?? chat.status,
          current: started ? toBulkModelChoice(current) : null,
          choice: toBulkModelChoice(choice),
          providerConfig: store.appPreferences[item.hostId]?.providerBinaries,
          catalogs: store.catalogs[item.hostId],
        })
        const editable = online && !viewOnly && started && chat.status !== 'archived'
        return {
          ...item,
          key,
          chat,
          host,
          online,
          parked,
          started,
          current,
          choice,
          preview,
          editable,
          ticked: editable && opensTicked(key) !== flipped.has(key),
        }
      }),
    [scopedItems, store, parkedByChat, rowTargets, opensTicked, flipped],
  )

  const plan = useMemo(() => planBulkRows(rows), [rows])
  const editableRows = rows.filter((row) => row.editable)
  const allTicked = editableRows.length > 0 && editableRows.every((row) => row.ticked)

  const groups = useMemo(() => {
    const byGroup = new Map<string, { id: string; label: string; rows: typeof rows }>()
    for (const row of rows) {
      const id = `${row.hostId}\n${row.chat.projectId}`
      const host = row.hostId !== primaryHostId && row.host ? shortHostName(row.host.name) : null
      const project = store.projects.find(
        (entry) => entry.computerId === row.hostId && entry.id === row.chat.projectId,
      )?.name
      const label = [project ?? say('Chats'), host].filter(Boolean).join(' · ')
      const group = byGroup.get(id) ?? { id, label, rows: [] }
      group.rows.push(row)
      byGroup.set(id, group)
    }
    return [...byGroup.values()]
  }, [rows, primaryHostId, say, store.projects])

  const fill = (keys: readonly string[]) => {
    tap()
    setRowTargets((current) => {
      const next = new Map(current)
      for (const row of rows)
        if (row.editable && keys.includes(row.key)) next.set(row.key, withPick(row.current, setAll))
      return next
    })
  }
  const toggle = (keys: readonly string[], on: boolean) => {
    tap()
    setFlipped((current) => {
      const next = new Set(current)
      for (const key of keys) {
        if (on === opensTicked(key)) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }

  const runner = {
    isOnline: (hostId: string) => store.isOnline(hostId),
    isViewOnly: (hostId: string) => store.computers.find((entry) => entry.id === hostId)?.access === 'viewer',
    configureBulk: (hostId: string, items: { taskId: string; choice: BulkModelChoice }[]) =>
      store.invoke(hostId, 'agent.configureBulk', items),
    // A host from before the bulk call: one item at a time through the composer's own switch, never mid-turn.
    fallbackConfigure: async (hostId: string, item: BulkModelExecutionItem): Promise<BulkModelItemResult> => {
      const row = rows.find((entry) => entry.hostId === hostId && entry.taskId === item.taskId)
      const skipped = (reason: BulkModelItemResult['reason'], message?: string): BulkModelItemResult => ({
        taskId: item.taskId,
        hostId,
        status: 'skipped',
        reason,
        ...(message ? { message } : {}),
      })
      const chat = row?.chat
      const base =
        chatRuns(chat, row?.parked) ??
        (chat?.sessionId
          ? {
              ...DEFAULT_AGENT_SETTINGS,
              provider: chat.provider,
              model: chat.model,
              effort: (chat.effort || null) as ReasoningEffort | null,
            }
          : null)
      if (!chat || !base) return skipped('no-session', 'This thread has not started yet.')
      const state = chat.executionState ?? chat.status
      if (chat.sessionId && (state === 'running' || state === 'starting'))
        return skipped('unsupported-host', 'Update this host to schedule model changes for running threads.')
      const merged = mergeBulkModelChoice(base, item.choice)
      const previous = bulkModelChoiceFromSettings(base)
      if (sameBulkModelChoice(previous, bulkModelChoiceFromSettings(merged)))
        return skipped('unchanged', 'Already using this model and login.')
      try {
        const applied = chat.sessionId
          ? (await store.invoke(hostId, 'agent.configure', chat.sessionId, merged)).settings
          : (await store.invoke(hostId, 'threads.editParked', item.taskId, { settings: merged }), merged)
        return {
          taskId: item.taskId,
          hostId,
          status: 'applied',
          ...(state === 'needs-input' ? { deferred: true } : {}),
          previous,
          applied: bulkModelChoiceFromSettings(applied),
        }
      } catch (reason) {
        const classified = classifyBulkConfigureError(reason, item.choice.provider)
        return skipped(classified.reason, classified.message)
      }
    },
  }

  const refreshTouched = (items: readonly { hostId: string; taskId: string }[]) => {
    const byHost = new Map<string, Set<string>>()
    for (const item of items) byHost.set(item.hostId, (byHost.get(item.hostId) ?? new Set<string>()).add(item.taskId))
    for (const [hostId, taskIds] of byHost) void store.refresh(hostId, taskIds)
  }

  const apply = async () => {
    if (applying || !plan.send.length) return
    setApplying(true)
    setError(null)
    try {
      const sent = rows
        .filter((row) => plan.send.includes(row.key))
        .map((row) => ({ hostId: row.hostId, taskId: row.taskId, choice: toBulkModelChoice(row.choice) }))
      const outcome = await executeBulkModelChange(sent, runner)
      const byKey = new Map(outcome.map((entry) => [`${entry.hostId ?? primaryHostId}:${entry.taskId}`, entry]))
      // Every ticked row reports back: what was sent, what had no change, and what was skipped and why.
      setResults(
        rows
          .filter((row) => row.ticked)
          .map(
            (row) =>
              byKey.get(row.key) ?? {
                taskId: row.taskId,
                hostId: row.hostId,
                status: 'skipped',
                reason: row.preview.reason ?? 'error',
                ...(row.preview.message ? { message: row.preview.message } : {}),
              },
          ),
      )
      refreshTouched(sent)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setApplying(false)
    }
  }

  const undoItems = useMemo(() => (results ? buildBulkUndoItems(results) : []), [results])
  const undo = async () => {
    if (undoing || !undoItems.length) return
    setUndoing(true)
    setError(null)
    try {
      setUndoResults(await executeBulkModelChange(undoItems, runner))
      refreshTouched(undoItems)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setUndoing(false)
    }
  }

  const editingRow = editing && editing !== 'all' ? rows.find((row) => row.key === editing) : undefined
  const several =
    providerAccountOrder(store.appPreferences[primaryHostId]?.providerBinaries, setAll.provider).length > 1
  const title = pickingAccount
    ? say('{0} account', { 0: providerName(setAll.provider) })
    : target?.kind === 'selection'
      ? say('Change model ({0})', { 0: selection?.items.length ?? 0 })
      : say('Change model')
  const titleByKey = new Map(rows.map((row) => [row.key, row.chat.title]))
  const unchangedResults = results?.filter((entry) => entry.reason === 'unchanged').length ?? 0
  const resultSummary = results
    ? summarizeBulkModelResults(results.filter((entry) => entry.reason !== 'unchanged'))
    : null
  const undoSummary = undoResults ? summarizeBulkModelResults(undoResults) : null

  return (
    <>
      <Sheet
        open={open && !editing}
        onClose={() => {
          if (applying || undoing) return
          setPickingAccount(false)
          onClose()
        }}
        title={title}
        presentation="screen"
        scroll={false}
        onBack={pickingAccount ? () => setPickingAccount(false) : undefined}
      >
        <View style={{ flex: 1 }}>
          <SheetScrollView style={{ flex: 1 }}>
            {pickingAccount ? (
              <AccountRows
                computerId={primaryHostId}
                provider={setAll.provider}
                model={setAll.model}
                accountId={setAll.settings?.accountId}
                onPick={(accountId) => {
                  setSetAll((prev) => withOptions(prev, { accountId }))
                  setPickingAccount(false)
                }}
              />
            ) : !results ? (
              <View style={{ paddingBottom: space.l }}>
                <T size={font.caption} tone="text2" style={{ marginHorizontal: space.l, marginTop: space.s }}>
                  {say(
                    'Each item keeps its own model and login until you change its row. Only changed rows are applied; defaults for new threads stay as they are.',
                  )}
                </T>
                {selection?.doneLeftOut ? (
                  <T size={font.caption} tone="text2" style={{ marginHorizontal: space.l, marginTop: space.xs }}>
                    {selection.doneLeftOut === 1
                      ? say('1 done thread left out')
                      : say('{0} done threads left out', { 0: selection.doneLeftOut })}
                  </T>
                ) : null}
                {target?.kind === 'chat' ? (
                  <View style={{ marginHorizontal: space.l, marginTop: space.m }}>
                    <Segmented
                      value={scope}
                      onChange={setScope}
                      options={[
                        { key: 'chat-and-threads', label: say('This chat and its threads') },
                        { key: 'chat-only', label: say('This chat only') },
                      ]}
                    />
                  </View>
                ) : null}

                <SheetGroup
                  title={say('Set all to')}
                  right={
                    <Button
                      kind="ghost"
                      size="sm"
                      title={say('Fill ticked rows')}
                      disabled={applying || !rows.some((row) => row.ticked)}
                      onPress={() => fill(rows.filter((row) => row.ticked).map((row) => row.key))}
                    />
                  }
                >
                  <Row
                    accessibilityLabel={`${say('Set all to')}: ${describe(setAll, primaryHostId)}`}
                    onPress={() => {
                      tap()
                      setEditing('all')
                    }}
                  >
                    <ProviderIcon provider={setAll.provider} size={16} />
                    <T style={{ flex: 1 }} numberOfLines={1}>
                      {describe(setAll, primaryHostId)}
                    </T>
                    <ChevronRight size={15} color={c.text3} />
                  </Row>
                  {several ? (
                    <AccountRow
                      computerId={primaryHostId}
                      provider={setAll.provider}
                      accountId={setAll.settings?.accountId}
                      onPress={() => {
                        tap()
                        setPickingAccount(true)
                      }}
                    />
                  ) : null}
                </SheetGroup>

                <Row
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: allTicked, disabled: !editableRows.length }}
                  disabled={!editableRows.length || applying}
                  onPress={() =>
                    toggle(
                      editableRows.map((row) => row.key),
                      !allTicked,
                    )
                  }
                  style={{ marginTop: space.s }}
                >
                  <Tick on={allTicked} />
                  <T size={font.caption} tone="text2" weight="600">
                    {say('Items ({0})', { 0: rows.length })}
                  </T>
                </Row>

                {!rows.length ? (
                  <T size={font.caption} tone="text2" style={{ marginHorizontal: space.l, marginTop: space.s }}>
                    {say('No threads that are not done')}
                  </T>
                ) : null}
                {groups.map((group) => (
                  <SheetGroup
                    key={group.id}
                    title={groups.length > 1 ? group.label : undefined}
                    right={
                      groups.length > 1 ? (
                        <Button
                          kind="ghost"
                          size="sm"
                          title={say('Fill this group')}
                          disabled={applying || !group.rows.some((row) => row.ticked)}
                          onPress={() => fill(group.rows.filter((row) => row.ticked).map((row) => row.key))}
                        />
                      ) : undefined
                    }
                  >
                    {group.rows.map((row) => {
                      const hostLabel = row.hostId !== primaryHostId && row.host ? shortHostName(row.host.name) : null
                      const changed = rowTargets.has(row.key) && row.preview.reason !== 'unchanged'
                      const skip =
                        row.preview.status === 'skip' && row.preview.reason !== 'unchanged'
                          ? say(bulkSkipReasonText(row.preview.reason))
                          : null
                      return (
                        <View
                          key={row.key}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'flex-start',
                            paddingLeft: space.l + row.depth * 14,
                            paddingRight: space.l,
                            paddingVertical: 10,
                            gap: space.s,
                            opacity: row.editable ? 1 : 0.6,
                          }}
                        >
                          <Pressable
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: row.ticked, disabled: !row.editable }}
                            accessibilityLabel={row.chat.title}
                            disabled={!row.editable || applying}
                            hitSlop={10}
                            onPress={() => toggle([row.key], !row.ticked)}
                          >
                            <Tick on={row.ticked} />
                          </Pressable>
                          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                              <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
                                {row.chat.title}
                              </T>
                              {hostLabel ? <Pill>{hostLabel}</Pill> : null}
                              <T size={font.caption} tone="text2">
                                {stateWord(row.chat, row.online, !!row.parked, say)}
                              </T>
                            </View>
                            {row.editable ? (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                                <Row
                                  accessibilityLabel={`${say('Model')}: ${describe(row.choice, row.hostId)}`}
                                  disabled={applying || !row.ticked}
                                  onPress={() => {
                                    tap()
                                    setEditing(row.key)
                                  }}
                                  style={{
                                    flex: 1,
                                    minHeight: 32,
                                    paddingHorizontal: space.s,
                                    paddingVertical: 4,
                                    borderRadius: radius.control,
                                    backgroundColor: c.fill,
                                  }}
                                >
                                  <ProviderIcon provider={row.choice.provider} size={14} />
                                  <T size={font.caption} numberOfLines={1} style={{ flex: 1 }}>
                                    {describe(row.choice, row.hostId)}
                                  </T>
                                  <ChevronRight size={13} color={c.text3} />
                                </Row>
                                {changed ? (
                                  <Button
                                    kind="ghost"
                                    size="sm"
                                    icon={RotateCcw}
                                    title=""
                                    accessibilityLabel={say('Keep its current model and login')}
                                    disabled={applying}
                                    onPress={() =>
                                      setRowTargets((current) => {
                                        const next = new Map(current)
                                        next.delete(row.key)
                                        return next
                                      })
                                    }
                                  />
                                ) : null}
                              </View>
                            ) : null}
                            <T size={font.caption} tone="text2" numberOfLines={1}>
                              {!row.started
                                ? say('Not started')
                                : changed
                                  ? say('Now: {0}', { 0: describe(row.current, row.hostId) })
                                  : row.editable
                                    ? say('No change')
                                    : describe(row.current, row.hostId)}
                            </T>
                            {row.preview.status === 'defer' ? (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                <Clock3 size={11} color={c.accent} />
                                <T size={font.caption} tone="accent">
                                  {say('Applies from its next turn')}
                                </T>
                              </View>
                            ) : null}
                            {skip ? (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                <CircleAlert size={11} color={c.need} />
                                <T size={font.caption} tone="need" numberOfLines={2} style={{ flex: 1 }}>
                                  {say('Skipped: {0}', { 0: skip })}
                                </T>
                              </View>
                            ) : null}
                          </View>
                        </View>
                      )
                    })}
                  </SheetGroup>
                ))}
              </View>
            ) : (
              <View style={{ paddingBottom: space.l }}>
                <View
                  style={{
                    marginHorizontal: space.l,
                    marginTop: space.m,
                    padding: space.m,
                    borderRadius: radius.control,
                    backgroundColor: c.fill,
                  }}
                >
                  <T weight="600">
                    {undoSummary
                      ? undoSummary.skipped > 0
                        ? say('Restored {0} items · {1} skipped', { 0: undoSummary.applied, 1: undoSummary.skipped })
                        : undoSummary.applied === 1
                          ? say('Restored 1 item')
                          : say('Restored {0} items', { 0: undoSummary.applied })
                      : countsLine('result', { ...resultSummary!, unchanged: unchangedResults }, say)}
                  </T>
                </View>
                <SheetGroup title={say('Results')}>
                  {(undoResults ?? results).map((entry) => {
                    const key = `${entry.hostId ?? primaryHostId}:${entry.taskId}`
                    const unchanged = entry.reason === 'unchanged'
                    const host =
                      entry.hostId && entry.hostId !== primaryHostId
                        ? store.computers.find((candidate) => candidate.id === entry.hostId)
                        : null
                    return (
                      <Row key={key} style={{ alignItems: 'flex-start', paddingVertical: 10 }}>
                        {entry.status === 'applied' ? (
                          <CircleCheck size={16} color={c.ok} style={{ marginTop: 2 }} />
                        ) : unchanged ? (
                          <CircleCheck size={16} color={c.text3} style={{ marginTop: 2 }} />
                        ) : (
                          <CircleAlert size={16} color={c.need} style={{ marginTop: 2 }} />
                        )}
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                            <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
                              {titleByKey.get(key) ?? entry.taskId}
                            </T>
                            {host ? <Pill>{shortHostName(host.name)}</Pill> : null}
                          </View>
                          <T size={font.caption} tone="text2">
                            {entry.status === 'applied'
                              ? entry.deferred
                                ? say('Applies from its next turn')
                                : undoResults
                                  ? say('Restored previous model and login')
                                  : say('Model and login updated')
                              : unchanged
                                ? say('No change')
                                : say(bulkSkipReasonText(entry.reason))}
                          </T>
                        </View>
                      </Row>
                    )
                  })}
                </SheetGroup>
              </View>
            )}
          </SheetScrollView>

          {!pickingAccount ? (
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: c.line,
                paddingHorizontal: space.l,
                paddingVertical: space.m,
                gap: space.s,
              }}
            >
              {error ? (
                <T size={font.caption} tone="bad">
                  {error}
                </T>
              ) : !results ? (
                <T size={font.caption} tone="text2">
                  {countsLine('preview', plan.counts, say)}
                </T>
              ) : null}
              <View style={{ flexDirection: 'row', gap: space.s }}>
                {!results ? (
                  <>
                    <Button
                      kind="secondary"
                      title={say('Cancel')}
                      onPress={onClose}
                      disabled={applying}
                      style={{ flex: 1 }}
                    />
                    <Button
                      kind="primary"
                      title={
                        applying
                          ? say('Applying…')
                          : plan.send.length
                            ? say('Apply to {0}', { 0: plan.send.length })
                            : say('Apply')
                      }
                      busy={applying}
                      disabled={applying || !plan.send.length}
                      onPress={() => void apply()}
                      style={{ flex: 1 }}
                    />
                  </>
                ) : (
                  <>
                    {undoItems.length > 0 && !undoResults ? (
                      <Button
                        kind="secondary"
                        icon={RotateCcw}
                        title={undoing ? say('Undoing…') : say('Undo')}
                        busy={undoing}
                        disabled={undoing}
                        onPress={() => void undo()}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                    <Button
                      kind="primary"
                      title={say('Done')}
                      disabled={undoing}
                      onPress={onClose}
                      style={{ flex: 1 }}
                    />
                  </>
                )}
              </View>
            </View>
          ) : null}
        </View>
      </Sheet>

      {open && editing ? (
        <ModelChip
          computerId={editingRow?.hostId ?? primaryHostId}
          value={editingRow ? editingRow.choice : setAll}
          onChange={(next) => {
            if (!editingRow) setSetAll(next)
            else setRowTargets((current) => new Map(current).set(editingRow.key, withPick(editingRow.current, next)))
          }}
          logins
          access={false}
          open
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}

function Tick({ on }: { on: boolean }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        width: 20,
        height: 20,
        marginTop: 1,
        borderRadius: 5,
        borderWidth: 1.5,
        borderColor: on ? c.primary : c.line,
        backgroundColor: on ? c.primary : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {on ? <Check size={13} color={c.primaryInk} strokeWidth={2.5} /> : null}
    </View>
  )
}
