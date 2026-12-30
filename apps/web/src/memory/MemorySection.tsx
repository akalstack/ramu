import { hostAway } from '@ramu/shared/chat/waitingSend'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { notify } from '@/components/app-toaster'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Brain, Plus } from '@/icons'
import { memoryCopy } from '@ramu/shared/personalMemory'
import { NO_PROJECT, type Memory, type MemoryInput } from '@ramu/shared/types'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import { ExtensionGrid, ExtensionItem, Quiet, SectionTitle, ToolSettingsHeader } from '../connectors/parts'
import { t, useLanguage } from '../i18n'
import { invokerFor, invokeUncachedOn } from '../ipc'
import { errorText } from '../lib/errors'
import { Dialog, type MenuEntry } from '../Menu'
import { useHostPreferences } from '../connectors/hostLogins'
import { ListToolbar, useListView, type ListFilter } from '../settings/ListView'
import { useComputers } from '../workspace/computers'
import { onHostChanges } from '../workspace/hostChanges'
import { useHostId } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'
import { MemoryDetail, type MemoryAct } from './MemoryDetail'
import { GLOBAL, KIND_LABELS, MemoryEditor } from './MemoryEditor'
import { MemoryImport } from './MemoryImport'
import { memoryRows, type HostMemory, type MemoryRow } from './memoryRows'

const ALL_HOSTS = 'all'
const NEW_NOTE: MemoryInput = { projectId: null, kind: 'feedback', title: '', content: '', tags: [], importance: 3 }
const inputOf = (memory: Memory): MemoryInput => ({
  projectId: memory.projectId,
  kind: memory.kind,
  title: memory.title,
  content: memory.content,
  tags: memory.tags,
  importance: memory.importance,
  expiresAt: memory.expiresAt,
})
const notesKey = (hostId: string) => ['ipc', hostId, 'memory.get']

/** What each host holds, read side by side, so one that does not answer keeps nothing of the others from showing. */
function useHostMemories(hostIds: readonly string[]) {
  const client = useQueryClient()
  const notes = useQueries({
    queries: hostIds.map((hostId) => ({
      queryKey: notesKey(hostId),
      queryFn: () => invokeUncachedOn(hostId, 'memory.get'),
    })),
  })
  const projects = useQueries({
    queries: hostIds.map((hostId) => ({
      queryKey: ['ipc', hostId, 'projects.list'],
      queryFn: () => invokeUncachedOn(hostId, 'projects.list'),
    })),
  })
  const key = hostIds.join(',')
  const reload = useCallback(
    () => Promise.all(key.split(',').map((hostId) => client.invalidateQueries({ queryKey: notesKey(hostId) }))),
    [client, key],
  )
  useEffect(() => {
    const stops = key.split(',').map((hostId) =>
      onHostChanges(
        (channel, listener) => onHostEvent(hostId, channel, listener),
        ['memory:changed'],
        () => void client.invalidateQueries({ queryKey: notesKey(hostId) }),
      ),
    )
    return () => stops.forEach((stop) => stop())
  }, [client, key])
  const hosts = hostIds.flatMap((hostId, index): HostMemory[] => {
    const snapshot = notes[index]?.data
    if (!snapshot) return []
    return [
      { hostId, snapshot, projects: (projects[index]?.data ?? []).filter((project) => project.id !== NO_PROJECT) },
    ]
  })
  return {
    hosts,
    loading: notes.some((read) => read.isPending),
    /** The hosts whose notes could not be read, with why. */
    failed: hostIds.flatMap((hostId, index) =>
      notes[index]?.error && !notes[index].data ? [{ hostId, reason: errorText(notes[index].error) }] : [],
    ),
    reload,
  }
}

/**
 * Memory: the notes agents share, on the host shown and, under All hosts, on every connected one. Each is read from its
 * host and changed there; a personal note kept on every host is listed once.
 */
export function MemorySection({
  open: asked,
  onTaken,
  everyHost: startsEvery = false,
}: {
  /** A note opened on arrival, whichever filter it needs, such as one a turn saved. */
  open?: { id: string; host?: string } | null
  /** Called once `open` is answered, so closing it is final. */
  onTaken: () => void
  /** Opens on every host's notes, where the page around it shows every host. */
  everyHost?: boolean
}) {
  useLanguage()
  const shownHost = useHostId()
  const state = useComputers()
  const computers = state?.computers ?? []
  const connected = computers.filter((computer) => computer.status === 'connected').map((computer) => computer.id)
  const shownUp = !state || connected.includes(shownHost)
  const hostIds = [...(shownUp ? [shownHost] : []), ...connected.filter((id) => id !== shownHost)]
  const away = computers.filter((computer) => hostAway(computer.status) && computer.status !== 'rejected')
  const multi = hostIds.length > 1
  const hostName = (id: string) =>
    id === shownHost ? t('This host') : (computers.find((computer) => computer.id === id)?.name ?? id)
  const { hosts, loading, failed, reload } = useHostMemories(hostIds)

  // Customize names the shown host, so one other host's notes alone are listed by choosing that host there. While the
  // shown host is away, the others' notes are what is left to list.
  const [everyHost, setEveryHost] = useState(startsEvery)
  const hostFilter = shownUp && !(everyHost && multi) ? shownHost : ALL_HOSTS
  const [scope, setScope] = useState('all')
  const [status, setStatus] = useState<Memory['status']>('active')
  const rows = memoryRows(hosts, shownHost)
  const view = useListView(rows, {
    text: ({ memory }) => `${memory.title} ${memory.content} ${memory.tags.join(' ')}`,
    match: ({ memory, holders }) =>
      memory.status === status &&
      (hostFilter === ALL_HOSTS || holders.includes(hostFilter)) &&
      (scope === 'all' || (scope === GLOBAL ? memory.projectId === null : memory.projectId === scope)),
    size: 50,
    filterKey: `${scope}|${status}|${hostFilter}`,
  })

  const [openNote, setOpenNote] = useState<{ id: string; hostId: string } | null>(null)
  const [editing, setEditing] = useState<{ id?: string; hostId: string; start: MemoryInput } | null>(null)
  const [deleting, setDeleting] = useState<MemoryRow | null>(null)
  const [importing, setImporting] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  // An edit may move a shared note's newest version to another host, so any host keeping it finds it.
  const find = (note: { id: string; hostId?: string }) =>
    rows.find((row) => row.memory.id === note.id && (!note.hostId || row.holders.includes(note.hostId)))
  const opened = openNote && find(openNote)
  const wanted = asked && (find({ id: asked.id, hostId: asked.host }) ?? (loading ? null : find({ id: asked.id })))
  const answered = useRef<object | null>(null)
  useEffect(() => {
    // Rows are made again on each render, and one request opens once.
    if (!asked || answered.current === asked || (!wanted && loading)) return
    answered.current = asked
    setOpenNote(wanted ? { id: wanted.memory.id, hostId: wanted.hostId } : null)
    setMissing(!wanted)
    onTaken()
  }, [asked, wanted, loading, onTaken])

  const act: MemoryAct = async (work) => {
    try {
      await work()
      await reload()
      return true
    } catch (reason) {
      notifyError(errorText(reason), 'Memory')
      return false
    }
  }
  const projectsOf = (hostId: string) => hosts.find((host) => host.hostId === hostId)?.projects ?? []
  // The scope filter offers every listed host's projects; the same project on two hosts has an id on each.
  const projects = useMemo(
    () => [
      ...new Map(
        hosts
          .filter((host) => hostFilter === ALL_HOSTS || host.hostId === hostFilter)
          .flatMap((host) => host.projects)
          .map((project) => [project.id, project]),
      ).values(),
    ],
    [hosts, hostFilter],
  )
  const projectName = (row: MemoryRow) =>
    row.memory.projectId
      ? (projectsOf(row.hostId).find((project) => project.id === row.memory.projectId)?.name ?? t('Removed repository'))
      : t('All repositories')
  /**
   * Sends one note to another host under the same id, saying where it came from; a project's note goes to the project
   * of the same name there. Sending it again later updates that copy.
   */
  const copyTo = (row: MemoryRow, target: string) =>
    act(async () => {
      const { memory } = row
      let projectId = memory.projectId
      if (projectId) {
        const name = projectsOf(row.hostId).find((project) => project.id === projectId)?.name
        const there = name
          ? (await invokerFor(target)('projects.list')).find((project) => project.name === name)
          : undefined
        if (!there)
          throw new Error(
            t('{0} has no repository named {1}. Add it there first.', { 0: hostName(target), 1: name ?? projectId }),
          )
        projectId = there.id
      }
      const from = computers.find((computer) => computer.id === row.hostId)?.name ?? hostName(row.hostId)
      const result = await invokerFor(target)('memory.adopt', [{ ...memoryCopy(memory), projectId }], from)
      notify.add({
        id: `memory-copy:${memory.id}:${target}`,
        type: 'info',
        timeout: TOAST_MS.info,
        title:
          result.added + result.updated
            ? t('Copied “{0}” to {1}', { 0: memory.title, 1: hostName(target) })
            : t('{0} already has this note or a newer version of it.', { 0: hostName(target) }),
      })
    })
  const copies = (row: MemoryRow): MenuEntry[] =>
    row.memory.projectId?.startsWith('identity:')
      ? []
      : connected
          .filter((id) => id !== row.hostId)
          .map((id) => ({ key: id, label: hostName(id), onSelect: () => void copyTo(row, id) }))
  const edit = (row: MemoryRow) => {
    setOpenNote(null)
    setEditing({ id: row.memory.id, hostId: row.hostId, start: inputOf(row.memory) })
  }
  const menuOf = (row: MemoryRow): MenuEntry[] => {
    const invoke = invokerFor(row.hostId)
    if (row.memory.status === 'archived')
      return [
        {
          key: 'restore',
          label: t('Restore'),
          onSelect: () => void act(() => invoke('memory.restore', row.memory.id)),
        },
        { key: 'delete', label: t('Delete…'), danger: true, onSelect: () => setDeleting(row) },
      ]
    const targets = copies(row)
    return [
      { key: 'edit', label: t('Edit'), onSelect: () => edit(row) },
      ...(targets.length ? [{ key: 'copy', label: t('Copy to host…'), submenu: targets }] : []),
      {
        key: 'archive',
        label: t('Archive'),
        onSelect: () => void act(() => invoke('memory.archive', row.memory.id)),
      },
    ]
  }
  const hostOption = (id: string) => ({ value: id, label: hostName(id) })
  const unreachable = shownUp ? null : t('{name} is not reachable right now.', { name: hostName(shownHost) })
  const filters: ListFilter[] = [
    ...(multi && shownUp
      ? [
          {
            key: 'host',
            label: t('Host'),
            value: hostFilter,
            options: [hostOption(shownHost), { value: ALL_HOSTS, label: t('All hosts') }],
            onChange: (host: string) => {
              setEveryHost(host === ALL_HOSTS)
              // Another host's repositories have ids of their own, so one chosen here would match nothing there.
              if (scope !== GLOBAL) setScope('all')
            },
          },
        ]
      : []),
    {
      key: 'scope',
      label: t('Scope'),
      value: scope,
      options: [
        { value: 'all', label: t('Everything') },
        { value: GLOBAL, label: t('All repositories') },
        ...projects.map((project) => ({ value: project.id, label: project.name })),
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
      onChange: (next) => setStatus(next === 'archived' ? 'archived' : 'active'),
    },
  ]
  const off = useHostPreferences().memory?.enabled === false
  const unlisted = hostFilter === ALL_HOSTS || !shownUp ? away : []
  const narrowed = view.query.trim() !== '' || scope !== 'all'
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('Memory')}
        description={t('Notes agents save and read on every provider, so the next thread knows what this one learned.')}
        query={view.query}
        onQuery={view.setQuery}
        placeholder={t('Search memories')}
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              disabled={!shownUp}
              title={unreachable ?? (multi ? t('Imports to {0}', { 0: hostName(shownHost) }) : undefined)}
              onClick={() => setImporting(shownHost)}
            >
              {t('Import…')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!shownUp}
              title={unreachable ?? (multi ? t('Saves on {0}', { 0: hostName(shownHost) }) : undefined)}
              onClick={() =>
                setEditing({
                  hostId: shownHost,
                  start: {
                    ...NEW_NOTE,
                    projectId: projectsOf(shownHost).some((project) => project.id === scope) ? scope : null,
                  },
                })
              }
            >
              <Plus size={13} aria-hidden />
              {t('Add')}
            </Button>
          </>
        }
      />
      {off && (
        <Quiet>
          {t('Shared memory is off, so agents neither read nor save these.')}{' '}
          <Button
            variant="link"
            size="xs"
            className="p-0 text-caption"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('ramu:settings', {
                  detail: { section: 'memory', target: 'Shared memory', host: shownHost },
                }),
              )
            }
          >
            {t('Open settings')}
          </Button>
        </Quiet>
      )}
      {missing && <Quiet>{t('That memory is no longer saved here.')}</Quiet>}
      {unlisted.map((host) => (
        <Quiet key={host.id}>
          {t('{0} is not reachable, so its memories are not listed.', { 0: hostName(host.id) })}
        </Quiet>
      ))}
      {failed
        .filter(({ hostId }) => hostFilter === ALL_HOSTS || hostId === hostFilter)
        .map(({ hostId, reason }) => (
          <Quiet key={hostId} alert>
            {t("{0}'s memories could not be read: {1}", { 0: hostName(hostId), 1: reason })}{' '}
            <Button variant="link" size="xs" className="p-0 text-caption" onClick={() => void reload()}>
              {t('Try again')}
            </Button>
          </Quiet>
        ))}
      <ListToolbar view={{ ...view, searchable: false }} label={t('Search memories')} filters={filters} />
      <SectionTitle title={t('Saved memories')} count={hosts.length ? view.matched.length : undefined} />
      {view.matched.length > 0 && (
        <ExtensionGrid label={t('Saved memories')}>
          {view.paged.shown.map((row) => (
            <ExtensionItem
              key={`${row.hostId}:${row.memory.id}`}
              name={row.memory.title}
              title={row.memory.title}
              icon={<Brain size={14} />}
              subtitle={row.memory.content}
              muted={row.memory.status === 'archived'}
              badge={
                <span className="flex items-center gap-1.5">
                  {row.memory.importance >= 5 && <Badge variant="outline">{t('Essential')}</Badge>}
                  <Badge variant="outline">
                    {row.memory.projectId ? projectName(row) : t(KIND_LABELS[row.memory.kind])}
                  </Badge>
                  {hostFilter === ALL_HOSTS && (
                    <Badge variant="outline" title={row.everywhere ? t('Kept the same on every host') : undefined}>
                      {row.everywhere ? t('Every host') : hostName(row.hostId)}
                    </Badge>
                  )}
                </span>
              }
              menu={{ label: t('Actions for {name}', { name: row.memory.title }), items: menuOf(row) }}
              onOpen={() => setOpenNote({ id: row.memory.id, hostId: row.hostId })}
            />
          ))}
        </ExtensionGrid>
      )}
      {view.paged.more}
      {loading && <LoadingLine />}
      {!loading && !view.matched.length && hosts.length > 0 && (
        <Quiet>
          {narrowed
            ? t('No memories match.')
            : status === 'archived'
              ? t('No archived memories.')
              : t('No saved memories yet. Agents save them as they work, or you can use Add or Import.')}
        </Quiet>
      )}
      {opened && !editing && !deleting && (
        <MemoryDetail
          key={opened.memory.id}
          row={opened}
          host={multi ? (opened.everywhere ? t('Every host') : hostName(opened.hostId)) : null}
          project={projectName(opened)}
          follows={connected.length > 1}
          copies={copies(opened)}
          here={opened.hostId === shownHost}
          invoke={invokerFor(opened.hostId)}
          act={act}
          onEdit={() => edit(opened)}
          onDelete={() => setDeleting(opened)}
          onClose={() => setOpenNote(null)}
        />
      )}
      {deleting && (
        <Dialog
          title={t('Delete “{name}”?', { name: deleting.memory.title })}
          confirmLabel={t('Delete')}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void act(() => invokerFor(deleting.hostId)('memory.delete', deleting.memory.id)).then((done) => {
              if (!done) return
              setDeleting(null)
              setOpenNote(null)
            })
          }
        >
          <p className="m-0 text-control">{t('It is deleted for good, with its history.')}</p>
        </Dialog>
      )}
      {editing && (
        <MemoryEditor
          title={editing.id ? t('Edit memory') : t('Add a memory')}
          start={editing.start}
          projects={projectsOf(editing.hostId)}
          note={multi ? t('Saves on {0}', { 0: hostName(editing.hostId) }) : undefined}
          onSave={(input) => act(() => invokerFor(editing.hostId)('memory.save', input, editing.id))}
          onClose={() => setEditing(null)}
        />
      )}
      {importing && (
        <MemoryImport
          projects={projectsOf(importing)}
          invoke={invokerFor(importing)}
          onClose={() => {
            setImporting(null)
            void reload()
          }}
        />
      )}
    </div>
  )
}
