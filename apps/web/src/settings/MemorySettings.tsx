import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { ListToolbar, useListView } from './ListView'
import { SettingsScopeContext, useSettingsInvoke } from './SettingsScope'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { errorText } from '../lib/errors'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Archive, Copy, History, Pencil, Plus, RotateCcw, Trash2 } from '@/icons'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { takeLibraryFocus } from '../summaries/libraryFocus'
import { DateTime } from 'luxon'
import { t } from '../i18n'
import { Dropdown, Menu } from '../Menu'
import { invokeOn, invokerFor, ramu } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { notices } from '../chat/notificationCenter'
import { onHostEvent, useWorkspace } from '../workspace/workspace'
import { useComputers } from '../workspace/computers'
import { isPersonal, memoryCopy } from '@ramu/shared/personalMemory'
import { memoryRows, type HostMemory, type MemoryRow } from './memoryRows'
import { providerName } from '@ramu/shared/providers/providers'
import { memorySourceThread } from '@ramu/shared/chat/memorySource'
import {
  MEMORY_KINDS,
  NO_PROJECT,
  type Memory,
  type MemoryInput,
  type MemoryKind,
  type MemoryPreferences,
} from '@ramu/shared/types'
import { MEMORY_IMPORT_NAMES } from '@ramu/shared/memoryImport'
import { SettingsEmpty } from './cards'
import { MemoryImport } from './MemoryImport'

const KIND_LABELS: Record<MemoryKind, string> = {
  user: 'About you',
  feedback: 'Feedback',
  project: 'Project',
  reference: 'Reference',
}
const GLOBAL = 'global'

export function MemorySettings({
  value,
  onChange,
}: {
  value: MemoryPreferences
  onChange: (value: MemoryPreferences) => void
}) {
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0">
      <SettingsGroupTitle>{t('Memory')}</SettingsGroupTitle>
      <SettingsRow setting="memory.enabled">
        <SettingsLabel
          title={t('Shared memory')}
          help={t(
            'Agents on every provider read and save the same notes, including during threads. Learning also saves lasting lessons after threads. Applies when a thread starts or restarts.',
          )}
        />
        <Switch
          aria-label={t('Shared memory')}
          checked={value.enabled}
          onCheckedChange={(enabled) => onChange({ ...value, enabled })}
        />
      </SettingsRow>
      {value.enabled && (
        <>
          <SettingsRow setting="memory.dream">
            <SettingsLabel
              title={t('Memory cleanup')}
              help={t(
                'Once a day, merge duplicates and archive unused notes. Notes you wrote are never changed. Uses model tokens. Anything archived can be restored.',
              )}
            />
            <Switch
              aria-label={t('Memory cleanup')}
              checked={value.dream}
              onCheckedChange={(dream) => onChange({ ...value, dream })}
            />
          </SettingsRow>
        </>
      )}
    </div>
  )
}

export function MemoryBrowser() {
  const scopedInvoke = useSettingsInvoke()
  const scope = useContext(SettingsScopeContext)
  const computers = useComputers()
  const ws = useWorkspace()
  const currentId = computers?.current ?? ''
  const reachable = (scope?.targets ?? []).filter((target) => target.snapshot)
  // Under All hosts with several hosts, each host's notes are read from that host and changed there.
  const multi = scope?.target === 'all' && reachable.length > 1
  const hostIds = multi ? reachable.map((target) => target.id || currentId) : [scope?.primaryId || currentId]
  const hostKey = hostIds.join(',')
  const callOn = useCallback(
    (hostId: string) => (multi && hostId ? invokerFor(hostId) : scopedInvoke),
    [multi, scopedInvoke],
  )
  const hostName = (id: string) =>
    id === currentId ? t('This host') : (computers?.computers.find((computer) => computer.id === id)?.name ?? id)
  const [hosts, setHosts] = useState<HostMemory[] | null>(null)
  const [history, setHistory] = useState<{
    id: string
    hostId: string
    entries: Awaited<ReturnType<typeof ramu.invoke<'memory.history'>>>
  } | null>(null)
  const [scopeFilter, setScope] = useState('all')
  const [hostFilter, setHostFilter] = useState('all')
  const [status, setStatus] = useState<Memory['status']>('active')
  const rows = useMemo(() => memoryRows(hosts ?? [], currentId, multi), [hosts, currentId, multi])
  const view = useListView(rows, {
    text: ({ memory: m }) => `${m.title} ${m.content} ${m.tags.join(' ')}`,
    match: ({ memory: m, hostId, everywhere }) =>
      m.status === status &&
      (!multi || hostFilter === 'all' || hostId === hostFilter || !!everywhere) &&
      (scopeFilter === 'all' || (scopeFilter === GLOBAL ? m.projectId === null : m.projectId === scopeFilter)),
    filterKey: `${scopeFilter}|${status}|${multi ? hostFilter : ''}`,
  })
  const { setQuery } = view
  const [editing, setEditing] = useState<{ id?: string; hostId: string; input: MemoryInput } | null>(null)
  const [importing, setImporting] = useState(false)
  const reload = useCallback(
    () =>
      Promise.all(
        hostKey.split(',').map(async (hostId): Promise<HostMemory> => {
          const call = callOn(hostId)
          const [snapshot, projects] = await Promise.all([
            call('memory.get'),
            call('projects.list').catch(() => ws.projects),
          ])
          return { hostId, snapshot, projects: projects.filter((project) => project.id !== NO_PROJECT) }
        }),
      ).then(setHosts),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a host's projects are read with its notes; the open window's list is only the fallback
    [hostKey, callOn],
  )
  const snapshot =
    hosts?.find((host) => host.hostId === (multi ? currentId : hostIds[0]))?.snapshot ?? hosts?.[0]?.snapshot
  // A summary item that was clicked: show just that note, wherever it is.
  const focused = useRef<{ id: string; title: string } | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  useEffect(() => {
    const take = () => {
      const item = takeLibraryFocus('memory')
      if (!item) return
      focused.current = item
      setQuery(item.title)
      setScope('all')
      setHostFilter('all')
    }
    take()
    window.addEventListener('ramu:library-focus', take)
    return () => window.removeEventListener('ramu:library-focus', take)
  }, [setQuery])
  useEffect(() => {
    const target = focused.current && rows.find((row) => row.memory.id === focused.current!.id)?.memory
    if (!target) return
    focused.current = null
    setStatus(target.status)
    setFocusedId(target.id)
  }, [rows])
  useEffect(() => {
    if (!focusedId) return
    const card = document.getElementById(`memory-${focusedId}`)
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    card?.classList.add('flash')
    const timer = window.setTimeout(() => card?.classList.remove('flash'), 1400)
    return () => window.clearTimeout(timer)
  }, [focusedId, status])
  useEffect(() => {
    void reload().catch((e) => notifyError(errorText(e), 'Memory'))
    const stops = hostKey
      .split(',')
      .map((hostId) => onHostEvent(hostId, 'memory:changed', () => void reload().catch(() => {})))
    return () => stops.forEach((stop) => stop())
  }, [reload, hostKey])
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await reload()
    } catch (e) {
      notifyError(errorText(e), 'Memory')
    }
  }
  const projectsOf = (hostId: string) =>
    hosts?.find((host) => host.hostId === hostId)?.projects ?? ws.projects.filter((p) => p.id !== NO_PROJECT)
  // The scope filter offers every listed host's projects; the same project on two hosts has an id on each.
  const projects = [
    ...new Map(
      (hosts ?? [{ projects: ws.projects.filter((p) => p.id !== NO_PROJECT) }])
        .flatMap((host) => host.projects)
        .map((project) => [project.id, project]),
    ).values(),
  ]
  const projectName = (hostId: string, id: string | null) =>
    id ? (projectsOf(hostId).find((p) => p.id === id)?.name ?? t('Removed project')) : t('All projects')
  // Where a new note is saved: the host the list is filtered to, otherwise this one.
  const addHost = multi ? (hostFilter !== 'all' ? hostFilter : currentId) : hostIds[0]!
  // Import lists notes against one host's projects, so under All hosts it waits for the Host filter to pick one.
  const importHost = multi ? (hostFilter !== 'all' ? hostFilter : null) : hostIds[0]!
  const others = (hostId: string) =>
    (computers?.computers ?? []).filter((computer) => computer.id !== hostId && computer.status === 'connected')
  /**
   * Sends one note to another host under the same id, saying where it came from; a project's note goes to the project
   * of the same name there. Sending it again later updates that copy.
   */
  const copyTo = (row: MemoryRow, target: string) =>
    act(async () => {
      const m = row.memory
      let projectId = m.projectId
      if (projectId) {
        const name = projectsOf(row.hostId).find((p) => p.id === projectId)?.name
        const there = name ? (await invokeOn(target, 'projects.list')).find((p) => p.name === name) : undefined
        if (!there)
          throw new Error(
            t('{0} has no project named {1}. Add it there first.', { 0: hostName(target), 1: name ?? projectId }),
          )
        projectId = there.id
      }
      const from = computers?.computers.find((computer) => computer.id === row.hostId)?.name ?? hostName(row.hostId)
      const result = await invokeOn(target, 'memory.adopt', [{ ...memoryCopy(m), projectId }], from)
      notices.add({
        id: `memory-copy:${m.id}:${target}`,
        type: 'info',
        title:
          result.added + result.updated
            ? t('Copied “{0}” to {1}', { 0: m.title, 1: hostName(target) })
            : t('{0} already has this note or a newer version of it.', { 0: hostName(target) }),
      })
    })
  const shown = view.matched
  const paged = view.paged
  const author = (m: Memory) =>
    m.source.actor === 'agent' && m.source.provider
      ? providerName(m.source.provider)
      : m.source.actor === 'dream'
        ? t('Memory cleanup')
        : t('You')
  const save = () =>
    editing &&
    act(async () => {
      await callOn(editing.hostId)('memory.save', editing.input, editing.id)
      setEditing(null)
    })
  return (
    <div className="memory-browser flex flex-col gap-2 mt-2">
      <SettingsGroupTitle className="mt-6 mb-1">
        {t('Saved memories')}
        {hosts && shown.length > 0 ? ` · ${shown.length}` : ''}
      </SettingsGroupTitle>
      <ListToolbar
        view={view}
        alwaysShow
        label={t('Search memories')}
        filters={[
          ...(multi
            ? [
                {
                  key: 'host',
                  label: t('Host'),
                  value: hostFilter,
                  options: [
                    { value: 'all', label: t('All hosts') },
                    ...hostIds.map((id) => ({ value: id, label: hostName(id) })),
                  ],
                  onChange: setHostFilter,
                },
              ]
            : []),
          {
            key: 'scope',
            label: t('Scope'),
            width: 'wide',
            value: scopeFilter,
            options: [
              { value: 'all', label: t('Everything') },
              { value: GLOBAL, label: t('All projects') },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ],
            onChange: setScope,
          },
          {
            key: 'status',
            label: t('Status'),
            value: status,
            options: [
              { value: 'active', label: t('Active') },
              { value: 'archived', label: t('Archived') },
            ],
            onChange: (s) => setStatus(s === 'archived' ? 'archived' : 'active'),
          },
        ]}
        actions={
          <>
            <Button
              variant="secondary"
              className="bg-fill hover:bg-fill-hover flex-none h-8! min-h-8!"
              disabled={!importHost}
              title={
                !importHost
                  ? t('Choose a host in the Host filter to import into.')
                  : multi
                    ? t('Imports to {0}', { 0: hostName(importHost) })
                    : undefined
              }
              onClick={() => setImporting(true)}
            >
              {t('Import…')}
            </Button>
            <Button
              variant="secondary"
              className="bg-fill hover:bg-fill-hover flex-none h-8! min-h-8!"
              title={multi ? t('Saves on {0}', { 0: hostName(addHost) }) : undefined}
              onClick={() =>
                setEditing({
                  hostId: addHost,
                  input: {
                    projectId:
                      scopeFilter !== 'all' &&
                      scopeFilter !== GLOBAL &&
                      projectsOf(addHost).some((p) => p.id === scopeFilter)
                        ? scopeFilter
                        : null,
                    kind: 'feedback',
                    title: '',
                    content: '',
                    tags: [],
                    importance: 3,
                  },
                })
              }
            >
              <Plus size={13} />
              {t('Add')}
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 small text-caption text-muted-foreground">
        <span className="flex-none">
          {snapshot?.dreaming
            ? t('Cleaning up memory…')
            : snapshot?.dreamedAt
              ? t('Last cleanup {0}', { 0: DateTime.fromMillis(snapshot.dreamedAt).toRelative() ?? '' })
              : t('Not cleaned up yet')}
        </span>
        {snapshot?.error && (
          <span
            className="min-w-0 basis-full text-bad [overflow-wrap:anywhere] line-clamp-3"
            role="alert"
            title={snapshot.error}
          >
            {snapshot.error}
          </span>
        )}
      </div>
      {editing && !editing.id && (
        <MemoryEditor
          value={editing.input}
          projects={projectsOf(editing.hostId)}
          onChange={(input) => setEditing({ ...editing, input })}
          onSave={() => void save()}
          onCancel={() => setEditing(null)}
        />
      )}
      {!hosts && <SettingsEmpty>{t('Loading…')}</SettingsEmpty>}
      {hosts && !shown.length && (
        <SettingsEmpty>
          {status === 'archived'
            ? t('No archived memories.')
            : t('No saved memories yet. Agents save them as they work, or you can use Add or Import.')}
        </SettingsEmpty>
      )}
      {paged.shown.map((row) => {
        const m = row.memory
        const invoke = callOn(row.hostId)
        const targets = others(row.hostId)
        return editing?.id === m.id && editing.hostId === row.hostId ? (
          <MemoryEditor
            key={`${row.hostId}:${m.id}`}
            value={editing.input}
            projects={projectsOf(editing.hostId)}
            onChange={(input) => setEditing({ ...editing, input })}
            onSave={() => void save()}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <article
            key={`${row.hostId}:${m.id}`}
            id={`memory-${m.id}`}
            className="memory-card [&.flash]:[animation:settings-flash_1.4s_ease-out] group bg-fill rounded-(--radius-m) px-3 py-2 [border:1px_solid_transparent]"
          >
            <div className="flex min-h-7 items-center gap-2">
              <Badge variant="secondary">{t(KIND_LABELS[m.kind])}</Badge>
              {multi && (
                <Badge variant="outline" title={row.everywhere ? t('Kept the same on every host') : undefined}>
                  {row.everywhere ? t('Every host') : hostName(row.hostId)}
                </Badge>
              )}
              <span className="muted text-muted-foreground small text-caption">
                {projectName(row.hostId, m.projectId)}
              </span>
              {m.importance >= 4 && (
                <span className="muted text-muted-foreground small text-caption">
                  {m.importance >= 5 ? t('Essential') : t('Important')}
                </span>
              )}
              <span className="grow" />
              {m.status === 'active' ? (
                <>
                  {targets.length > 0 && !m.projectId?.startsWith('identity:') && (
                    <Menu
                      label={t('Copy to host…')}
                      icon={<Copy size={12} />}
                      align="end"
                      items={[
                        { key: 'heading', heading: t('Copy to') },
                        ...targets.map((computer) => ({
                          key: computer.id,
                          label: hostName(computer.id),
                          onSelect: () => void copyTo(row, computer.id),
                        })),
                      ]}
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center"
                    aria-label={t('Edit memory')}
                    onClick={() =>
                      setEditing({
                        id: m.id,
                        hostId: row.hostId,
                        input: {
                          projectId: m.projectId,
                          kind: m.kind,
                          title: m.title,
                          content: m.content,
                          tags: m.tags,
                          importance: m.importance,
                          expiresAt: m.expiresAt,
                        },
                      })
                    }
                  >
                    <Pencil size={12} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center"
                    aria-label={t('Archive memory')}
                    onClick={() => void act(() => invoke('memory.archive', m.id))}
                  >
                    <Archive size={12} />
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center"
                    aria-label={t('Restore memory')}
                    onClick={() => void act(() => invoke('memory.restore', m.id))}
                  >
                    <RotateCcw size={12} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center"
                    aria-label={t('Delete memory')}
                    onClick={() => {
                      if (confirm(t('Delete “{name}” permanently? Its history is deleted too.', { name: m.title })))
                        void act(() => invoke('memory.delete', m.id))
                    }}
                  >
                    <Trash2 size={12} />
                  </Button>
                </>
              )}
            </div>
            <h4 className="text-body font-medium m-0">{m.title}</h4>
            <p className="muted text-muted-foreground whitespace-pre-wrap leading-[1.5] m-[2px_0_4px] line-clamp-3">
              {m.content}
            </p>
            <div className="flex items-center gap-2">
              <span className="muted text-muted-foreground small text-caption">
                {[
                  m.source.importedFrom
                    ? m.source.importedFrom === 'file'
                      ? t('Imported')
                      : t('Imported from {0}', { 0: MEMORY_IMPORT_NAMES[m.source.importedFrom] })
                    : m.source.copiedFrom
                      ? t('Copied from {0}', { 0: m.source.copiedFrom })
                      : t('Saved by {0}', { 0: author(m) }),
                  ...(isPersonal(m) && others(row.hostId).length > 0 ? [t('Follows you to your hosts')] : []),
                  t('Used {0}×', { 0: m.useCount }),
                  t('Updated {0}', { 0: DateTime.fromMillis(m.updatedAt).toRelative() ?? '' }),
                  ...(m.archivedReason ? [m.archivedReason] : []),
                ].join(' · ')}
              </span>
              <span className="grow" />
              {(!multi || row.hostId === currentId) && <MemorySource memory={m} />}
              <Button
                variant="ghost"
                size="sm"
                className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground small text-caption"
                aria-label={t('Memory history')}
                onClick={() =>
                  void act(async () =>
                    setHistory({ id: m.id, hostId: row.hostId, entries: await invoke('memory.history', m.id) }),
                  )
                }
              >
                <History size={12} />
                {t('History')}
              </Button>
            </div>
            {history?.id === m.id && history.hostId === row.hostId && (
              <div className="flex flex-col gap-2">
                {history.entries.map((entry, index) => (
                  <details key={index}>
                    <summary>
                      {new Date(entry.at).toLocaleString()} · {entry.actor} · {entry.reason ?? entry.action}
                    </summary>
                    <div className="grid grid-cols-2 gap-2 text-caption">
                      <div>
                        <strong>{t('Earlier revision')}</strong>
                        <pre className="whitespace-pre-wrap">{entry.before?.content ?? t('No earlier text')}</pre>
                      </div>
                      <div>
                        <strong>{t('Current memory')}</strong>
                        <pre className="whitespace-pre-wrap">{m.content}</pre>
                      </div>
                    </div>
                    {entry.before?.content && (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void act(async () => {
                            await invoke('memory.revert', m.id, index, m.updatedAt)
                            setHistory(null)
                          })
                        }
                      >
                        {t('Restore revision')}
                      </Button>
                    )}
                  </details>
                ))}
              </div>
            )}
          </article>
        )
      })}
      {paged.more}
      {importing && importHost && (
        <MemoryImport
          projects={projectsOf(importHost)}
          on={multi ? callOn(importHost) : undefined}
          onClose={() => {
            setImporting(false)
            void act(async () => {})
          }}
        />
      )}
    </div>
  )
}

function MemoryEditor({
  value,
  projects,
  onChange,
  onSave,
  onCancel,
}: {
  value: MemoryInput
  projects: { id: string; name: string }[]
  onChange: (value: MemoryInput) => void
  onSave: () => void
  onCancel: () => void
}) {
  return (
    <div className="memory-editor flex flex-col gap-2 bg-card rounded-(--radius-m) p-3">
      <div className="flex items-center gap-2">
        <Dropdown
          label={t('Kind')}
          value={value.kind}
          options={MEMORY_KINDS.map((kind) => ({ value: kind, label: t(KIND_LABELS[kind]) }))}
          onChange={(kind) => onChange({ ...value, kind: kind as MemoryKind })}
        />
        <Dropdown
          label={t('Scope')}
          value={value.projectId ?? GLOBAL}
          options={[
            { value: GLOBAL, label: t('All projects') },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ]}
          onChange={(scope) => onChange({ ...value, projectId: scope === GLOBAL ? null : scope })}
        />
        <Dropdown
          label={t('Importance')}
          value={String(value.importance ?? 3)}
          options={[
            { value: '1', label: t('Minor') },
            { value: '3', label: t('Normal') },
            { value: '4', label: t('Important') },
            { value: '5', label: t('Essential') },
            ...(value.importance === 2 ? [{ value: '2', label: '2' }] : []),
          ]}
          onChange={(importance) => onChange({ ...value, importance: Number(importance) })}
        />
      </div>
      <Input
        aria-label={t('Title')}
        placeholder={t('Title')}
        value={value.title}
        maxLength={160}
        onChange={(e) => onChange({ ...value, title: e.target.value })}
      />
      <Textarea
        aria-label={t('Memory')}
        placeholder={t('What should every agent remember?')}
        value={value.content}
        maxLength={4000}
        rows={4}
        onChange={(e) => onChange({ ...value, content: e.target.value })}
      />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" className="bg-fill hover:bg-fill-hover" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          variant="default"
          className={PRIMARY_ACTION_CLASS}
          disabled={!value.title.trim() || !value.content.trim()}
          onClick={onSave}
        >
          {t('Save memory')}
        </Button>
      </div>
    </div>
  )
}

/** The thread a note was saved in: a link while that thread exists, a plain note once it is gone. */
function MemorySource({ memory }: { memory: Memory }) {
  const ws = useWorkspace()
  const source = memorySourceThread(memory.source, new Set(ws.tasks.map((task) => task.id)))
  if (source.state === 'none') return null
  if (source.state === 'unavailable')
    return <span className="text-muted-foreground small text-caption">{t('Source thread unavailable')}</span>
  return (
    <Button
      variant="ghost"
      size="sm"
      className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground small text-caption"
      onClick={() => {
        ws.openTask(source.taskId)
        if (source.sessionId && source.eventSeq !== undefined) {
          ws.openView(source.taskId, { kind: 'agent', sessionId: source.sessionId, sourceSeq: source.eventSeq })
        }
      }}
    >
      {t('Open source thread')}
    </Button>
  )
}
