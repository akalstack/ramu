import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, GitBranch, GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { startedState } from '@ramu/shared/chat/threadCard'
import { foldFinished, touchedByProject, type TouchedCheckout } from '@ramu/shared/chat/touchedProjects'
import { parentThreadId } from '@ramu/shared/workThreads'
import { NO_PROJECT, type DirEntry, type Task } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { ipcQueryKeyOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { useGitChanges } from '../../git/useGitChangeCount'
import { useHost } from '../../workspace/HostProvider'
import { useWorkspace } from '../../workspace/workspace'
import { useThreadChanges } from '../../views/agent/reviewChanges'
import { TreeCaret } from './TreeCaret'
import { TreeLoading } from './TreeLoading'
import { TreeRow, type TreeRowHandlers } from './TreeRow'
import { REPO_TREE_CLASS, TREE_CHILDREN_CLASS } from './constants'

const ignore = () => {}
const HANDLERS = (open: (entry: DirEntry) => void): TreeRowHandlers => ({
  onContextMenu: ignore,
  onContextKey: ignore,
  onDragOver: ignore,
  onDragLeave: ignore,
  onDrop: ignore,
  onDragEnd: ignore,
  onDragStart: (event) => event.preventDefault(),
  onOpenPinned: (entry) => entry.kind === 'file' && open(entry),
  onClick: (_event, entry) => open(entry),
})

/**
 * What a chat's threads did, in the chat's own Explorer: the projects it started threads in, each thread with its
 * branch, how it stands and how many files it changed. A thread opens its checkout read-only, its files in the chat's
 * viewer, its changes and its pull request, so the chat is never left; Open the thread stays for editing. A thread whose
 * checkout is gone is named once and not listed; a host that cannot answer shows nothing here.
 */
export function TouchedProjects({ chatId }: { chatId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const [open, setOpen] = useState(true)
  // A thread started since the list was read asks again.
  const started = useMemo(
    () =>
      ws.tasks
        .filter((task) => parentThreadId(task) === chatId)
        .map((task) => task.id)
        .sort()
        .join(','),
    [ws.tasks, chatId],
  )
  const touched = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'chats.touched', chatId, started),
    queryFn: () => queryInvokerFor(host.id)('chats.touched', chatId),
    retry: false,
    staleTime: 30_000,
  })
  const data = touched.data
  const rows = useMemo(
    () =>
      (data?.threads ?? []).flatMap((entry) => {
        const task = ws.tasks.find((each) => each.id === entry.taskId)
        // A thread deleted since the list was read is simply gone.
        return task ? [{ task, checkouts: entry.checkouts }] : []
      }),
    [data, ws.tasks],
  )
  // An older host has no list, so the section is absent there.
  if (!data) return null
  const groups = touchedByProject(rows)
  const gone = data.gone.length
  return (
    <section className="mb-1.5 border-t border-(--line) pt-1.5" aria-label={t('Projects in this chat')}>
      <Button
        variant="tree"
        className="tree-root flex h-7 w-full items-center justify-start gap-1.5 rounded-(--radius-s) bg-transparent p-[3px_4px] text-left text-muted-foreground"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <TreeCaret open={open} />
        <span className="min-w-0 truncate font-medium">{t('Projects in this chat')}</span>
        <span className="ml-auto flex-none text-caption tabular-nums">{rows.length + data.remote.length}</span>
      </Button>
      {open && (
        <div className="flex flex-col gap-1">
          {!rows.length && !data.remote.length && !data.gone.length && (
            <p className="m-0 px-2 py-1 text-caption text-muted-foreground" data-empty="">
              {t('Threads this chat starts will show their project here.')}
            </p>
          )}
          {groups.map((group) => (
            <ProjectGroup key={group.projectId} chatId={chatId} projectId={group.projectId} threads={group.threads} />
          ))}
          {data.remote.map((thread, index) => (
            <div
              key={thread.taskId ?? index}
              className="flex min-h-7 flex-col px-2 py-1 text-control text-muted-foreground"
              data-remote-thread=""
            >
              <span className="truncate text-foreground">{thread.title}</span>
              <span className="truncate text-caption">
                {thread.state === 'pending'
                  ? t('Waiting for {0}', { '0': thread.hostName })
                  : thread.state === 'failed'
                    ? t('Did not start on {0}', { '0': thread.hostName })
                    : t('On {0}. Open it there to browse its files.', { '0': thread.hostName })}
              </span>
            </div>
          ))}
          {gone > 0 && (
            <p className="m-0 px-2 py-1 text-caption text-muted-foreground" role="status" data-gone="">
              {gone === 1
                ? t('1 thread no longer has a checkout, so it is not listed.')
                : t('{0} threads no longer have a checkout, so they are not listed.', { '0': gone })}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

type Row = { task: Task; checkouts: TouchedCheckout[] }

function ProjectGroup({ chatId, projectId, threads }: { chatId: string; projectId: string; threads: Row[] }) {
  useLanguage()
  const ws = useWorkspace()
  const [showDone, setShowDone] = useState(false)
  const name = projectId === NO_PROJECT ? t('No project') : (ws.projects.find((p) => p.id === projectId)?.name ?? '')
  const { open, done } = foldFinished(threads, ({ task }) => !!task.doneAt || task.status === 'archived')
  const shown = showDone ? [...open, ...done] : open
  return (
    <div className="flex flex-col" data-touched-project={projectId}>
      <div className="flex h-6 items-center px-2 text-caption font-medium tracking-wide text-muted-foreground uppercase">
        <span className="min-w-0 truncate">{name}</span>
      </div>
      {shown.map((row) => (
        <ThreadEntry key={row.task.id} chatId={chatId} row={row} />
      ))}
      {done.length > 0 && (
        <Button
          variant="ghost"
          size="xs"
          className="self-start font-normal text-muted-foreground"
          aria-expanded={showDone}
          onClick={() => setShowDone(!showDone)}
        >
          {showDone ? t('Hide finished') : t('Show {0} finished', { '0': done.length })}
        </Button>
      )}
    </div>
  )
}

/** One thread: how it stands, its branch and changes; its checkout opens read-only below it once asked for. */
function ThreadEntry({ chatId, row }: { chatId: string; row: Row }) {
  useLanguage()
  const ws = useWorkspace()
  const { task, checkouts } = row
  const [open, setOpen] = useState(false)
  const { refreshBindings } = ws
  const bindings = ws.bindings[task.id]
  // Read once the thread is on screen, so a long list reads only what is shown.
  useEffect(() => {
    if (!bindings) void refreshBindings(task.id).catch(() => undefined)
  }, [bindings, refreshBindings, task.id])
  const changes = useGitChanges(task.id, bindings ?? [])
  const review = useThreadChanges(task.id)
  const state = startedState({}, task, task.goalState)
  const branch = checkouts.find((checkout) => checkout.branch)?.branch ?? null
  const pr = task.pullRequest
  const facts = [
    state.label ? t(state.label, state.values) : task.status === 'archived' ? t('Archived') : t('Idle'),
    changes.count === 1 ? t('1 file changed') : changes.count > 1 ? t('{0} files changed', { '0': changes.count }) : '',
  ].filter(Boolean)
  return (
    <div className={REPO_TREE_CLASS} data-touched-thread={task.id}>
      <div className="group/touched flex min-w-0 items-center">
        <Button
          variant="tree"
          className="flex h-auto min-h-7 min-w-0 flex-1 items-center justify-start gap-1.5 rounded-(--radius-s) bg-transparent p-[3px_4px] text-left"
          aria-expanded={open}
          title={t('Browse the files of {0} here, read only', { '0': task.title })}
          onClick={() => setOpen(!open)}
        >
          <TreeCaret open={open} />
          <StatusGlyph status={state.glyph} label={state.label ? t(state.label, state.values) : null} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-control">{task.title}</span>
            <span className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
              {branch && (
                <>
                  <GitBranch size={11} className="flex-none" aria-hidden="true" />
                  <span className="min-w-0 truncate">{branch}</span>
                </>
              )}
              {facts.length > 0 && (
                <span className="flex-none tabular-nums">
                  {branch ? ' · ' : ''}
                  {facts.join(' · ')}
                </span>
              )}
            </span>
          </span>
        </Button>
      </div>
      {open && (
        <div className="flex flex-col gap-0.5 pb-1 pl-5" data-touched-open="">
          <div className="flex flex-wrap items-center gap-1 py-0.5">
            <Button
              variant="ghost"
              size="xs"
              className="font-normal text-muted-foreground"
              onClick={() => ws.openTask(task.id)}
            >
              {t('Open the thread')}
            </Button>
            {review && (
              <Button variant="ghost" size="xs" className="font-normal text-muted-foreground" onClick={review.open}>
                {t('Review changes')}
              </Button>
            )}
            {pr && (
              <Button
                variant="ghost"
                size="xs"
                className="font-normal text-muted-foreground"
                title={pr.title}
                onClick={() =>
                  ws.openView(chatId, {
                    kind: 'pull-request',
                    taskId: task.id,
                    repoId: pr.repoId,
                    url: pr.url,
                    number: pr.number,
                    title: pr.title,
                  })
                }
              >
                <GitPullRequest size={12} aria-hidden="true" />#{pr.number}
              </Button>
            )}
          </div>
          {checkouts.map((checkout) => (
            <CheckoutTree key={checkout.repoId} chatId={chatId} taskId={task.id} checkout={checkout} />
          ))}
        </div>
      )}
    </div>
  )
}

/** One folder of a thread's checkout: its files list as they are opened, and a file opens in this chat's viewer. */
function CheckoutTree({ chatId, taskId, checkout }: { chatId: string; taskId: string; checkout: TouchedCheckout }) {
  useLanguage()
  const ws = useWorkspace()
  const [expanded, setExpanded] = useState<Set<string>>(new Set([]))
  const toggle = (dir: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
  const open = (entry: DirEntry) => {
    if (entry.kind === 'dir') return toggle(entry.path)
    ws.openView(chatId, {
      kind: 'file',
      taskId,
      repoId: checkout.repoId,
      path: entry.path,
      readOnly: true,
      preview: true,
    })
  }
  const handlers = HANDLERS(open)
  return (
    <div className="flex flex-col" data-touched-checkout={checkout.repoId}>
      <Button
        variant="tree"
        className="flex h-7 items-center justify-start gap-1.5 rounded-(--radius-s) bg-transparent p-[3px_4px] text-left text-muted-foreground"
        aria-expanded={expanded.has('')}
        onClick={() => toggle('')}
      >
        <ChevronRight size={12} className={expanded.has('') ? 'rotate-90' : ''} aria-hidden="true" />
        <span className="min-w-0 truncate">{checkout.repoName}</span>
      </Button>
      {expanded.has('') && (
        <Listing taskId={taskId} repoId={checkout.repoId} dir="" depth={1} expanded={expanded} handlers={handlers} />
      )}
    </div>
  )
}

/** A folder's entries, read when the folder opens, with open folders below them. */
function Listing({
  taskId,
  repoId,
  dir,
  depth,
  expanded,
  handlers,
}: {
  taskId: string
  repoId: string
  dir: string
  depth: number
  expanded: Set<string>
  handlers: TreeRowHandlers
}) {
  const host = useHost()
  const listing = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'files.list', taskId, repoId, dir),
    queryFn: () => queryInvokerFor(host.id)('files.list', taskId, repoId, dir),
    retry: false,
  })
  if (listing.isPending) return <TreeLoading depth={depth} />
  if (listing.isError)
    return (
      <div className="px-2 py-1 text-caption text-muted-foreground" style={{ paddingLeft: 8 + depth * 12 }}>
        {t('Its files could not be read.')}
      </div>
    )
  return (
    <div className={TREE_CHILDREN_CLASS}>
      {listing.data.map((entry) => (
        <div key={entry.path}>
          <TreeRow
            entry={entry}
            depth={depth}
            repoId={repoId}
            isOpen={expanded.has(entry.path)}
            isSelected={false}
            isPicked={false}
            isDropTarget={false}
            handlers={handlers}
          />
          {entry.kind === 'dir' && expanded.has(entry.path) && (
            <Listing
              taskId={taskId}
              repoId={repoId}
              dir={entry.path}
              depth={depth + 1}
              expanded={expanded}
              handlers={handlers}
            />
          )}
        </div>
      ))}
    </div>
  )
}
