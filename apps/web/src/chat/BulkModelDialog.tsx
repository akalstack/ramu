import { useCallback, useEffect, useMemo, useState } from 'react'
import { CAPABILITIES } from '@ramu/contracts'
import {
  buildBulkUndoItems,
  bulkModelChoiceFromSettings,
  bulkSkipReasonText,
  classifyBulkConfigureError,
  collectChatScopeTasks,
  coveredBulkSelection,
  executeBulkModelChange,
  fillBulkTargets,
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
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import { providerName } from '@ramu/shared/providers/providers'
import { shortHostName } from '@ramu/shared/hostLabel'
import {
  DEFAULT_AGENT_SETTINGS,
  type AgentSessionInfo,
  type AgentSettings,
  type BackgroundStatus,
  type ParkedThread,
  type Task,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { Pill } from '@/components/tone'
import { StatusGlyph } from '@/components/status-glyph'
import { CheckCircle2, CircleAlert, Clock3, RotateCcw } from '@/icons'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { queryClient } from '../dataQueries'
import { Dialog } from '../Menu'
import { effortDisplayName, modelDisplayName } from '../models/ModelSets'
import { useAccountLabel } from '../settings/accountNames'
import { useComputers } from '../workspace/computers'
import { useWorkspace } from '../workspace/workspace'
import { useHostThreads } from '../work/hostThreads'
import { ownHostId } from '../hosts'
import { ramuHosts } from '../navigation/hostGroups'
import {
  HostCatalogModelBar,
  loadHostModelCatalog,
  type HostModelCatalog,
} from '../views/agent/components/HostModelBar'

export type BulkModelDialogTarget =
  | {
      kind: 'chat'
      hostId: string
      task: Task
      /** Opens with only these threads ticked and set to the chat's login. */
      move?: BulkLoginMove
    }
  | { kind: 'selection'; items: { hostId: string; task: Task }[] }

interface HostRuntimeInfo {
  online: boolean
  viewOnly: boolean
  olderHost: boolean
  sessionsByTask: Map<string, AgentSessionInfo>
  parkedByTask: Map<string, ParkedThread>
  /** That host's own models, sets and logins, read once for every row on it. */
  catalog: HostModelCatalog | null
}

const OFFLINE: HostRuntimeInfo = {
  online: false,
  viewOnly: false,
  olderHost: false,
  sessionsByTask: new Map(),
  parkedByTask: new Map(),
  catalog: null,
}

function itemKey(hostId: string, taskId: string): string {
  return `${hostId}:${taskId}`
}

function stateBadge(
  task: Task,
  session: AgentSessionInfo | undefined,
  parked: ParkedThread | undefined,
  hostOnline: boolean,
): { label: string; glyph: 'running' | 'needs-you' | 'failed' | 'done' | 'idle' } {
  if (!hostOnline) return { label: t('Offline'), glyph: 'idle' }
  if (task.status === 'archived') return { label: t('Archived'), glyph: 'idle' }
  const state = session?.state ?? task.status
  if (state === 'running' || state === 'starting') return { label: t('Running'), glyph: 'running' }
  if (state === 'needs-input') return { label: t('Needs you'), glyph: 'needs-you' }
  if (state === 'failed') return { label: t('Failed'), glyph: 'failed' }
  if (parked) return { label: t('Waiting'), glyph: 'idle' }
  if (task.doneAt) return { label: t('Done'), glyph: 'done' }
  return { label: t('Idle'), glyph: 'idle' }
}

function previewLine(counts: { applied: number; deferred: number; unchanged: number; skipped: number }): string {
  const parts = [
    counts.applied === 0
      ? t('Nothing to change')
      : counts.applied === 1
        ? t('Will change 1 item')
        : t('Will change {0} items', { 0: counts.applied }),
  ]
  if (counts.deferred) parts.push(t('{0} on next turn', { 0: counts.deferred }))
  if (counts.unchanged) parts.push(t('{0} no change', { 0: counts.unchanged }))
  if (counts.skipped) parts.push(t('{0} skipped', { 0: counts.skipped }))
  return parts.join(' · ')
}

function resultLine(counts: { applied: number; deferred: number; skipped: number }, unchanged: number): string {
  const parts = [
    counts.applied === 0
      ? t('No items changed')
      : counts.applied === 1
        ? t('Applied to 1 item')
        : t('Applied to {0} items', { 0: counts.applied }),
  ]
  if (counts.deferred) parts.push(t('{0} on next turn', { 0: counts.deferred }))
  if (unchanged) parts.push(t('{0} no change', { 0: unchanged }))
  if (counts.skipped) parts.push(t('{0} skipped', { 0: counts.skipped }))
  return parts.join(' · ')
}

/**
 * Changes the model, effort and login of a chat and the threads under it, or of the threads picked in Select mode.
 * Every row has its own picker, starting from what that item runs now, since an agent may have started each thread on a
 * different model and login; "Set all to…" fills the ticked rows at once. Only rows whose choice changed are sent.
 * Running threads switch from their next turn, rows that cannot take their choice say why, and Undo restores each
 * item's previous model and login. Settings defaults for new threads are never touched.
 */
export function BulkModelDialog({ target, onClose }: { target: BulkModelDialogTarget; onClose: () => void }) {
  useLanguage()
  const listed = useComputers()?.computers
  const computers = useMemo(() => listed ?? [], [listed])
  const hosts = ramuHosts(computers, ownHostId())
  const sources = useHostThreads(hosts)
  const { projects } = useWorkspace()
  const labelAccount = useAccountLabel('mention')

  const [scope, setScope] = useState<BulkModelScope>('chat-and-threads')
  const [targets, setTargets] = useState<Map<string, AgentSettings>>(() => new Map())
  const [setAll, setSetAll] = useState<AgentSettings | null>(null)
  /** Rows ticked or unticked by hand, against how the dialog opened them. */
  const [flipped, setFlipped] = useState<Set<string>>(() => new Set())
  const [hostInfo, setHostInfo] = useState<Map<string, HostRuntimeInfo>>(() => new Map())
  const [loading, setLoading] = useState(true)
  const [applying, setApplying] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [results, setResults] = useState<BulkModelItemResult[] | null>(null)
  const [undoResults, setUndoResults] = useState<BulkModelItemResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const primaryHostId = target.kind === 'chat' ? target.hostId : (target.items[0]?.hostId ?? ownHostId())

  const move = target.kind === 'chat' ? target.move : undefined
  const opensTicked = useCallback(
    (key: string) => !move || move.taskIds.some((taskId) => itemKey(primaryHostId, taskId) === key),
    [move, primaryHostId],
  )

  // Picked threads that are done are left out; the line under the title says how many.
  const selection = useMemo(
    () => (target.kind === 'selection' ? coveredBulkSelection(target.items, (item) => item.task) : null),
    [target],
  )

  // The chat and the threads under it across paired hosts that are not done, by the sidebar's own nesting rules.
  const scopedItems = useMemo(() => {
    if (selection)
      return selection.items.map(({ hostId, task }) => ({ task, hostId, taskId: task.id, depth: 0, isRoot: false }))
    if (target.kind !== 'chat') return []
    const hostByTask = new Map<string, string>()
    const allTasks: Task[] = []
    for (const source of sources)
      for (const entry of source.tasks) {
        hostByTask.set(entry.id, source.host)
        allTasks.push(entry)
      }
    if (!hostByTask.has(target.task.id)) {
      hostByTask.set(target.task.id, target.hostId)
      allTasks.push(target.task)
    }
    return collectChatScopeTasks(target.task, allTasks, (entry) => hostByTask.get(entry.id) ?? target.hostId, scope)
  }, [target, selection, sources, scope])

  const hostIdsKey = useMemo(
    () => [...new Set(scopedItems.map((item) => item.hostId))].sort().join('\n'),
    [scopedItems],
  )
  const taskIdsKey = useMemo(
    () => scopedItems.map((item) => itemKey(item.hostId, item.taskId)).join('\n'),
    [scopedItems],
  )

  // Each host's live sessions, parked starts, models and logins, and whether it serves the bulk call.
  useEffect(() => {
    let alive = true
    const involved = hostIdsKey ? hostIdsKey.split('\n') : []
    if (!involved.length) {
      setLoading(false)
      return
    }
    setLoading(true)
    void Promise.all(
      involved.map(async (hostId): Promise<readonly [string, HostRuntimeInfo]> => {
        const online = hostId === ownHostId() || computers.find((entry) => entry.id === hostId)?.status === 'connected'
        if (!online) return [hostId, OFFLINE]
        const [status, sessions, catalog] = await Promise.all([
          invokeOn(hostId, 'background.status').catch(() => null as BackgroundStatus | null),
          invokeOn(hostId, 'agent.all').catch(() => [] as AgentSessionInfo[]),
          loadHostModelCatalog(hostId).catch(() => null),
        ])
        const sessionsByTask = new Map<string, AgentSessionInfo>()
        for (const session of sessions) {
          if (session.parentId) continue
          const prev = sessionsByTask.get(session.taskId)
          if (!prev || session.createdAt >= prev.createdAt) sessionsByTask.set(session.taskId, session)
        }
        const parkedByTask = new Map<string, ParkedThread>()
        await Promise.all(
          scopedItems
            .filter((item) => item.hostId === hostId && !sessionsByTask.has(item.taskId))
            .map(async (item) => {
              const parked = await invokeOn(hostId, 'threads.parked', item.taskId).catch(() => null)
              if (parked) parkedByTask.set(item.taskId, parked)
            }),
        )
        return [
          hostId,
          {
            online: true,
            viewOnly: status?.access === 'viewer',
            olderHost: status?.capabilities !== undefined && !status.capabilities.includes(CAPABILITIES.bulkConfigure),
            sessionsByTask,
            parkedByTask,
            catalog,
          },
        ]
      }),
    ).then((entries) => {
      if (!alive) return
      setHostInfo(new Map(entries))
      const info = new Map(entries).get(primaryHostId)
      if (move && info)
        setTargets(
          (current) =>
            new Map([
              ...move.taskIds.flatMap((taskId) => {
                const settings = info.sessionsByTask.get(taskId)?.settings ?? info.parkedByTask.get(taskId)?.settings
                return settings
                  ? [[itemKey(primaryHostId, taskId), { ...settings, accountId: move.accountId }] as const]
                  : []
              }),
              ...current,
            ]),
        )
      setLoading(false)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the hosts and items in scope
  }, [hostIdsKey, taskIdsKey])

  const rows = useMemo(
    () =>
      scopedItems.map((item) => {
        const info = hostInfo.get(item.hostId)
        const session = info?.sessionsByTask.get(item.taskId)
        const parked = info?.parkedByTask.get(item.taskId)
        const currentSettings = session?.settings ?? parked?.settings ?? null
        const key = itemKey(item.hostId, item.taskId)
        const targetSettings = targets.get(key) ?? currentSettings
        const online =
          info?.online ??
          (item.hostId === ownHostId() || computers.find((c) => c.id === item.hostId)?.status === 'connected')
        const preview = previewBulkModelItem({
          hostOnline: online,
          viewOnly: info?.viewOnly ?? false,
          olderHost: info?.olderHost ?? false,
          archived: item.task.status === 'archived',
          hasTarget: !!currentSettings,
          state: session?.state ?? item.task.status,
          current: currentSettings && bulkModelChoiceFromSettings(currentSettings),
          // An item that has not started has nothing to compare; the preview skips it before reading the choice.
          choice: bulkModelChoiceFromSettings(targetSettings ?? DEFAULT_AGENT_SETTINGS),
          providerConfig: info?.catalog?.app.providerBinaries,
          catalogs: info?.catalog?.catalogs,
        })
        const editable = online && !info?.viewOnly && !!currentSettings && item.task.status !== 'archived'
        return {
          ...item,
          key,
          info,
          session,
          parked,
          currentSettings,
          targetSettings,
          online,
          preview,
          editable,
          ticked: editable && opensTicked(key) !== flipped.has(key),
        }
      }),
    [scopedItems, hostInfo, computers, targets, opensTicked, flipped],
  )

  // "Set all to…" starts from what the chat (or the first item) runs now.
  const seed = rows.find((row) => row.currentSettings)?.currentSettings ?? null
  const setAllValue = setAll ?? seed
  const primaryCatalog = hostInfo.get(primaryHostId)?.catalog ?? null

  const plan = useMemo(() => planBulkRows(rows), [rows])
  const editableRows = rows.filter((row) => row.editable)
  const allTicked = editableRows.length > 0 && editableRows.every((row) => row.ticked)

  const groups = useMemo(() => {
    const byGroup = new Map<string, { id: string; label: string; rows: typeof rows }>()
    for (const row of rows) {
      const id = `${row.hostId}\n${row.task.projectId}`
      const project = projects.find((entry) => entry.id === row.task.projectId)?.name
      const host = row.hostId === primaryHostId ? null : computers.find((entry) => entry.id === row.hostId)?.name
      const label = [project ?? t('Chats'), host && shortHostName(host)].filter(Boolean).join(' · ')
      const group = byGroup.get(id) ?? { id, label, rows: [] }
      group.rows.push(row)
      byGroup.set(id, group)
    }
    return [...byGroup.values()]
  }, [rows, projects, computers, primaryHostId])

  const fill = (keys: readonly string[]) => {
    if (!setAllValue) return
    const picked = rows.filter((row) => row.editable && keys.includes(row.key))
    setTargets((current) =>
      fillBulkTargets(
        current,
        picked.map((row) => ({ key: row.key, base: row.currentSettings! })),
        bulkModelChoiceFromSettings(setAllValue),
      ),
    )
  }
  const setRow = (key: string, settings: AgentSettings) => setTargets((current) => new Map(current).set(key, settings))
  const resetRow = (key: string) =>
    setTargets((current) => {
      const next = new Map(current)
      next.delete(key)
      return next
    })
  const toggle = (keys: readonly string[], on: boolean) =>
    setFlipped((current) => {
      const next = new Set(current)
      for (const key of keys) {
        if (on === opensTicked(key)) next.delete(key)
        else next.add(key)
      }
      return next
    })

  const describe = (settings: AgentSettings | null, info: HostRuntimeInfo | undefined): string => {
    if (!settings) return t('Not started')
    const found = info?.catalog?.catalogs
      .find((entry) => entry.provider === settings.provider)
      ?.models.find((entry) => entry.id === settings.model || (!settings.model && entry.isDefault))
    const name = found
      ? modelLabel(found).name
      : modelDisplayName(settings.model || `${providerName(settings.provider)} default`)
    const effort = settings.effort ? effortDisplayName(settings.effort, settings.provider) : ''
    const login = labelAccount(settings.provider, settings.accountId, undefined, info?.catalog?.app.providerBinaries)
    return [name, effort, login].filter(Boolean).join(' · ')
  }

  const runner = {
    isOnline: (hostId: string) => hostInfo.get(hostId)?.online ?? false,
    isViewOnly: (hostId: string) => hostInfo.get(hostId)?.viewOnly ?? false,
    configureBulk: (hostId: string, items: { taskId: string; choice: BulkModelChoice }[]) =>
      invokeOn(hostId, 'agent.configureBulk', items),
    // A host from before the bulk call: one item at a time through the composer's own switch, never mid-turn.
    fallbackConfigure: async (hostId: string, item: BulkModelExecutionItem): Promise<BulkModelItemResult> => {
      const info = hostInfo.get(hostId)
      const session = info?.sessionsByTask.get(item.taskId)
      const parked = info?.parkedByTask.get(item.taskId)
      const skipped = (reason: BulkModelItemResult['reason'], message?: string): BulkModelItemResult => ({
        taskId: item.taskId,
        hostId,
        status: 'skipped',
        reason,
        ...(message ? { message } : {}),
      })
      const base = session?.settings ?? parked?.settings
      if (!base) return skipped('no-session', 'This thread has not started yet.')
      if (session && (session.state === 'running' || session.state === 'starting'))
        return skipped('unsupported-host', 'Update this host to schedule model changes for running threads.')
      const merged = mergeBulkModelChoice(base, item.choice)
      const previous = bulkModelChoiceFromSettings(base)
      if (sameBulkModelChoice(previous, bulkModelChoiceFromSettings(merged)))
        return skipped('unchanged', 'Already using this model and login.')
      try {
        const applied = session
          ? (await invokeOn(hostId, 'agent.configure', session.id, merged)).settings
          : (await invokeOn(hostId, 'threads.editParked', item.taskId, { settings: merged }), merged)
        return {
          taskId: item.taskId,
          hostId,
          status: 'applied',
          ...(session?.state === 'needs-input' ? { deferred: true } : {}),
          previous,
          applied: bulkModelChoiceFromSettings(applied),
        }
      } catch (reason) {
        const classified = classifyBulkConfigureError(reason, item.choice.provider)
        return skipped(classified.reason, classified.message)
      }
    },
  }

  const refresh = (hostIds: Iterable<string>) => {
    for (const hostId of new Set(hostIds)) {
      void queryClient.invalidateQueries({ queryKey: ['host-overview', hostId] })
      void sources.find((entry) => entry.host === hostId)?.store?.refresh()
    }
  }

  const apply = async () => {
    if (applying || !plan.send.length) return
    setApplying(true)
    setError(null)
    try {
      const sent = rows.filter((row) => plan.send.includes(row.key))
      const outcome = await executeBulkModelChange(
        sent.map((row) => ({
          hostId: row.hostId,
          taskId: row.taskId,
          choice: bulkModelChoiceFromSettings(row.targetSettings!),
        })),
        runner,
      )
      const byKey = new Map(outcome.map((entry) => [itemKey(entry.hostId ?? primaryHostId, entry.taskId), entry]))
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
      refresh(sent.map((row) => row.hostId))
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
      refresh(undoItems.map((entry) => entry.hostId))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setUndoing(false)
    }
  }

  const title =
    target.kind === 'chat'
      ? t('Change model for this chat and its threads')
      : t('Change model for {0} selected items', { 0: selection?.items.length ?? 0 })
  const titleByKey = new Map(rows.map((row) => [row.key, row.task.title]))
  const unchangedResults = results?.filter((entry) => entry.reason === 'unchanged').length ?? 0
  const resultSummary = results
    ? summarizeBulkModelResults(results.filter((entry) => entry.reason !== 'unchanged'))
    : null
  const undoSummary = undoResults ? summarizeBulkModelResults(undoResults) : null
  const hostLabel = (hostId: string) =>
    hostId === primaryHostId ? null : shortHostName(computers.find((entry) => entry.id === hostId)?.name ?? hostId)

  return (
    <Dialog
      title={title}
      confirmLabel={
        results
          ? t('Done')
          : applying
            ? t('Applying…')
            : plan.send.length
              ? t('Apply to {0}', { 0: plan.send.length })
              : t('Apply')
      }
      confirmDisabled={results ? undoing : loading || applying || !plan.send.length}
      cancellable={!results}
      closable={!!results}
      busy={applying || undoing}
      error={error}
      onConfirm={results ? onClose : () => void apply()}
      onCancel={onClose}
      footerLeading={
        results && undoItems.length > 0 && !undoResults ? (
          <Button
            variant="secondary"
            className="mr-auto whitespace-nowrap"
            disabled={undoing}
            onClick={() => void undo()}
          >
            <RotateCcw size={14} /> {undoing ? t('Undoing…') : t('Undo')}
          </Button>
        ) : undefined
      }
    >
      <div className="dialog-wide flex flex-col gap-3 text-foreground">
        {!results ? (
          <>
            <p className="m-0! text-caption text-muted-foreground">
              {t(
                'Each item keeps its own model and login until you change its row. Only changed rows are applied; defaults for new threads stay as they are.',
              )}
            </p>
            {!!selection?.doneLeftOut && (
              <p className="m-0! text-caption text-muted-foreground" role="note">
                {selection.doneLeftOut === 1
                  ? t('1 done thread left out')
                  : t('{0} done threads left out', { 0: selection.doneLeftOut })}
              </p>
            )}
            {target.kind === 'chat' && (
              <SegmentedControl
                value={[scope]}
                onValueChange={(values) => {
                  const picked = values[0] as BulkModelScope | undefined
                  if (picked) setScope(picked)
                }}
              >
                <SegmentedItem value="chat-and-threads">{t('This chat and its threads')}</SegmentedItem>
                <SegmentedItem value="chat-only">{t('This chat only')}</SegmentedItem>
              </SegmentedControl>
            )}

            {setAllValue && primaryCatalog && (
              <div className="flex flex-wrap items-center gap-2 rounded-(--radius-m) bg-(--field) px-3 py-2">
                <span className="text-caption font-medium text-muted-foreground">{t('Set all to')}</span>
                <HostCatalogModelBar
                  hostId={primaryHostId}
                  catalog={primaryCatalog}
                  onCatalog={(catalog) =>
                    setHostInfo((current) => {
                      const info = current.get(primaryHostId)
                      return info ? new Map(current).set(primaryHostId, { ...info, catalog }) : current
                    })
                  }
                  settings={setAllValue}
                  onChange={setSetAll}
                  disabled={applying}
                  ownLogins
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="ml-auto"
                  disabled={applying || !rows.some((row) => row.ticked)}
                  onClick={() => fill(rows.filter((row) => row.ticked).map((row) => row.key))}
                >
                  {t('Fill ticked rows')}
                </Button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <label className="m-0! flex! items-center gap-2 text-caption font-medium text-muted-foreground">
                <Checkbox
                  checked={allTicked}
                  disabled={!editableRows.length || applying}
                  onCheckedChange={(value) =>
                    toggle(
                      editableRows.map((row) => row.key),
                      value === true,
                    )
                  }
                />
                {t('Items ({0})', { 0: rows.length })}
              </label>
            </div>

            <div className="flex flex-col gap-2" role="list" aria-label={t('Affected items')}>
              {!rows.length ? (
                <p className="m-0! px-2 py-3 text-caption text-muted-foreground">{t('No threads that are not done')}</p>
              ) : loading && !hostInfo.size ? (
                <p className="m-0! px-2 py-3 text-caption text-muted-foreground">{t('Loading items…')}</p>
              ) : (
                groups.map((group) => (
                  <section key={group.id} className="flex flex-col gap-0.5" aria-label={group.label}>
                    {groups.length > 1 && (
                      <div className="flex items-center justify-between gap-2 px-1">
                        <span className="truncate text-caption font-medium text-muted-foreground">{group.label}</span>
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={applying || !setAllValue || !group.rows.some((row) => row.ticked)}
                          onClick={() => fill(group.rows.filter((row) => row.ticked).map((row) => row.key))}
                        >
                          {t('Fill this group')}
                        </Button>
                      </div>
                    )}
                    {group.rows.map((row) => {
                      const badge = stateBadge(row.task, row.session, row.parked, row.online)
                      const host = hostLabel(row.hostId)
                      const changed = targets.has(row.key) && row.preview.reason !== 'unchanged'
                      const note =
                        row.preview.status === 'defer'
                          ? { tone: 'text-brand', icon: Clock3, text: t('Applies from its next turn') }
                          : row.preview.reason === 'unchanged'
                            ? null
                            : row.preview.status === 'skip'
                              ? {
                                  tone: 'text-need',
                                  icon: CircleAlert,
                                  text: t('Skipped: {0}', { 0: t(bulkSkipReasonText(row.preview.reason)) }),
                                  detail: row.preview.message,
                                }
                              : null
                      return (
                        <div
                          key={row.key}
                          role="listitem"
                          style={{ paddingLeft: `${8 + row.depth * 16}px` }}
                          className={`flex items-start gap-2.5 rounded-(--radius-s) py-1.5 pr-2 hover:bg-hover ${
                            row.editable ? '' : 'opacity-65'
                          }`}
                        >
                          <Checkbox
                            className="mt-1"
                            checked={row.ticked}
                            disabled={!row.editable || applying}
                            onCheckedChange={(value) => toggle([row.key], value === true)}
                            aria-label={row.task.title}
                          />
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex items-center gap-2">
                              <span className="min-w-0 flex-1 truncate text-control font-medium">{row.task.title}</span>
                              {host && <Pill className="shrink-0">{host}</Pill>}
                              <span className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
                                <StatusGlyph status={badge.glyph} size={10} />
                                {badge.label}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {row.editable && row.info?.catalog && row.targetSettings ? (
                                <HostCatalogModelBar
                                  hostId={row.hostId}
                                  catalog={row.info.catalog}
                                  onCatalog={(catalog) =>
                                    setHostInfo((current) => {
                                      const info = current.get(row.hostId)
                                      return info ? new Map(current).set(row.hostId, { ...info, catalog }) : current
                                    })
                                  }
                                  settings={row.targetSettings}
                                  onChange={(settings) => setRow(row.key, settings)}
                                  disabled={applying || !row.ticked}
                                  ownLogins
                                >
                                  {changed && (
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={t('Keep its current model and login')}
                                      title={t('Keep its current model and login')}
                                      disabled={applying}
                                      onClick={() => resetRow(row.key)}
                                    >
                                      <RotateCcw size={13} />
                                    </Button>
                                  )}
                                </HostCatalogModelBar>
                              ) : (
                                <span className="truncate text-caption text-muted-foreground">
                                  {describe(row.currentSettings, row.info)}
                                </span>
                              )}
                              {row.editable && (
                                <span className="text-caption text-muted-foreground">
                                  {changed
                                    ? t('Now: {0}', { 0: describe(row.currentSettings, row.info) })
                                    : t('No change')}
                                </span>
                              )}
                            </div>
                            {note && (
                              <span
                                className={`inline-flex items-center gap-1 text-caption ${note.tone}`}
                                title={'detail' in note ? note.detail : undefined}
                              >
                                <note.icon size={11} className="shrink-0" />
                                {note.text}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </section>
                ))
              )}
            </div>

            <div className="text-caption font-medium text-muted-foreground" role="status">
              {loading ? t('Checking items…') : previewLine(plan.counts)}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <div
              className="rounded-(--radius-m) bg-(--field) px-3 py-2.5 text-control font-medium text-foreground"
              role="status"
            >
              {undoSummary
                ? undoSummary.skipped > 0
                  ? t('Restored {0} items · {1} skipped', { 0: undoSummary.applied, 1: undoSummary.skipped })
                  : undoSummary.applied === 1
                    ? t('Restored 1 item')
                    : t('Restored {0} items', { 0: undoSummary.applied })
                : resultLine(resultSummary!, unchangedResults)}
            </div>
            <div className="flex flex-col gap-1" role="list" aria-label={t('Results')}>
              {(undoResults ?? results).map((entry) => {
                const key = itemKey(entry.hostId ?? primaryHostId, entry.taskId)
                const host = hostLabel(entry.hostId ?? primaryHostId)
                const unchanged = entry.reason === 'unchanged'
                return (
                  <div key={key} role="listitem" className="flex items-start gap-2 rounded-(--radius-s) px-2 py-1.5">
                    {entry.status === 'applied' ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-ok" />
                    ) : unchanged ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <CircleAlert size={14} className="mt-0.5 shrink-0 text-need" />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-control font-medium text-foreground">
                          {titleByKey.get(key) ?? entry.taskId}
                        </span>
                        {host && <Pill className="shrink-0">{host}</Pill>}
                      </div>
                      <span className="text-caption text-muted-foreground" title={entry.message}>
                        {entry.status === 'applied'
                          ? entry.deferred
                            ? t('Applies from its next turn')
                            : undoResults
                              ? t('Restored previous model and login')
                              : t('Model and login updated')
                          : unchanged
                            ? t('No change')
                            : t(bulkSkipReasonText(entry.reason))}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
