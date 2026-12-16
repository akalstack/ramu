import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, FilePenLine, FolderDown, FolderOpen, MoreHorizontal, Trash2 } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { formatSize } from '@ramu/shared/formatSize'
import { visibleName } from '@ramu/shared/text'
import type { RepositoryBinding } from '@ramu/shared/types'
import {
  SCRATCHPAD_REPO,
  scratchpadRepoId,
  type ScratchpadFile,
  type ScratchpadListing,
} from '@ramu/shared/workspace/scratchpad'
import { t, useLanguage } from '../../i18n'
import { copyText } from '../../ipc'
import { Dialog, Dropdown, Menu, timeAgo, useContextMenu, type MenuEntry } from '../../Menu'
import { notifyError } from '../../chat/Notifications'
import { errorText } from '../../lib/errors'
import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { useHost } from '../../workspace/HostProvider'
import { useWorkspace } from '../../workspace/workspace'
import { ipcQueryKeyOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { FileRowLabel } from '../FileRow'
import { ICON_BUTTON_CLASS, REPO_TREE_CLASS, TREE_CHILDREN_CLASS, TREE_ROOT_CLASS } from './constants'
import { TreeCaret } from './TreeCaret'

/** How often an open scratchpad is read again while its agent may be writing there; nothing watches it for changes. */
const OPEN_REFRESH_MS = 4000
const CLOSED_REFRESH_MS = 30_000

type Pending =
  | { kind: 'delete'; file: ScratchpadFile }
  | { kind: 'clear' }
  | { kind: 'move'; file: ScratchpadFile; repoId: string; target: string }

/**
 * The thread's scratchpad under its folders: what its agent made along the way (scripts, logs, drafts), kept out of
 * the project. Files open in the file viewer; each can be copied as a path, shown in Finder, moved into the project or
 * deleted, and the whole scratchpad cleared. A host from before scratchpads, or a context that is no thread, shows
 * nothing.
 */
export function ScratchpadTree({ taskId, bindings }: { taskId: string; bindings: RepositoryBinding[] }) {
  const host = useHost()
  const [open, setOpen] = useState(false)
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'scratchpad.list', taskId),
    queryFn: () => queryInvokerFor(host.id)('scratchpad.list', taskId),
    retry: false,
    refetchInterval: open ? OPEN_REFRESH_MS : CLOSED_REFRESH_MS,
  })
  useEffect(() => {
    const refresh = () => void query.refetch()
    window.addEventListener('ramu:refresh-explorer', refresh)
    return () => window.removeEventListener('ramu:refresh-explorer', refresh)
  })
  // An older host has no scratchpad to list, and a project view has no thread of its own.
  if (!query.data) return null
  return (
    <ScratchpadSection
      taskId={taskId}
      bindings={bindings}
      listing={query.data}
      open={open}
      setOpen={setOpen}
      refresh={() => void query.refetch()}
    />
  )
}

/** The scratchpad's section once the host has listed it. */
export function ScratchpadSection({
  taskId,
  bindings,
  listing,
  open,
  setOpen,
  refresh,
}: {
  taskId: string
  bindings: RepositoryBinding[]
  listing: ScratchpadListing
  open: boolean
  setOpen: (update: (open: boolean) => boolean) => void
  refresh: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [target, setTarget] = useState<ScratchpadFile | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const targetInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (pending?.kind === 'move') targetInput.current?.select()
  }, [pending?.kind])

  const folders = bindings.filter((binding) => binding.setupState === 'ready')
  const absolute = (file: ScratchpadFile | null) => (file ? `${listing.path}/${file.path}` : listing.path)
  const fail = (reason: unknown) => notifyError(errorText(reason), 'Explorer')
  const openFile = (file: ScratchpadFile, preview: boolean) =>
    // The thread's checkout may share its file tabs with other threads, so the tab names whose scratchpad it shows.
    ws.openView(taskId, { kind: 'file', repoId: scratchpadRepoId(taskId), path: file.path, preview })
  const reveal = (file: ScratchpadFile | null) =>
    void host.invoke('files.reveal', taskId, SCRATCHPAD_REPO, file?.path ?? '').catch(fail)
  const askMove = (file: ScratchpadFile) =>
    folders[0] && setPending({ kind: 'move', file, repoId: folders[0].repoId, target: file.path })
  const run = async () => {
    if (!pending || !canWrite()) return
    setBusy(true)
    setError(null)
    try {
      if (pending.kind === 'delete') await host.invoke('scratchpad.delete', taskId, pending.file.path)
      else if (pending.kind === 'clear') await host.invoke('scratchpad.clear', taskId)
      else {
        const landed = await host.invoke(
          'scratchpad.moveToProject',
          taskId,
          pending.file.path,
          pending.repoId,
          pending.target.trim(),
        )
        ws.openView(taskId, { kind: 'file', repoId: pending.repoId, path: landed, preview: false })
        window.dispatchEvent(new Event('ramu:refresh-explorer'))
      }
      setPending(null)
      refresh()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const fileItems = (file: ScratchpadFile): MenuEntry[] => [
    { key: 'open', label: t('Open'), onSelect: () => openFile(file, false) },
    {
      key: 'copy-path',
      label: (
        <>
          <Copy size={14} />
          {t('Copy path')}
        </>
      ),
      onSelect: () => void copyText(absolute(file)).catch(fail),
    },
    // Finder shows only this computer's disk.
    ...(host.isLocal
      ? [
          {
            key: 'reveal',
            label: (
              <>
                <FolderOpen size={14} />
                {t('Reveal in Finder')}
              </>
            ),
            onSelect: () => reveal(file),
          },
        ]
      : []),
    { key: 'separator', separator: true },
    {
      key: 'move',
      disabled: viewOnly || !folders.length,
      label: (
        <>
          <FolderDown size={14} />
          {t('Move to project…')}
        </>
      ),
      onSelect: () => askMove(file),
    },
    {
      key: 'delete',
      danger: true,
      disabled: viewOnly,
      label: (
        <>
          <Trash2 size={14} />
          {t('Delete file')}
        </>
      ),
      onSelect: () => setPending({ kind: 'delete', file }),
    },
  ]
  const folderItems: MenuEntry[] = [
    {
      key: 'copy-path',
      label: (
        <>
          <Copy size={14} />
          {t('Copy path')}
        </>
      ),
      onSelect: () => void copyText(listing.path).catch(fail),
    },
    ...(host.isLocal && listing.exists
      ? [
          {
            key: 'reveal',
            label: (
              <>
                <FolderOpen size={14} />
                {t('Reveal in Finder')}
              </>
            ),
            onSelect: () => reveal(null),
          },
        ]
      : []),
    { key: 'separator', separator: true },
    {
      key: 'clear',
      danger: true,
      disabled: viewOnly || !listing.count,
      label: (
        <>
          <Trash2 size={14} />
          {t('Clear scratchpad')}
        </>
      ),
      onSelect: () => setPending({ kind: 'clear' }),
    },
  ]
  const context = useContextMenu('Scratchpad actions', target ? fileItems(target) : folderItems)
  const used = listing.capBytes
    ? t('{0} of {1}', { 0: formatSize(listing.bytes), 1: formatSize(listing.capBytes) })
    : formatSize(listing.bytes)

  return (
    <div className={`${REPO_TREE_CLASS} -mx-2 mb-0 flex-none border-t border-(--line) px-2 pt-1`} data-scratchpad>
      {context.menu}
      <div className="flex items-center gap-0.5">
        <Button
          variant="tree"
          className={`${TREE_ROOT_CLASS} min-w-0 flex-1`}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          onContextMenu={(event) => {
            setTarget(null)
            context.onContextMenu(event)
          }}
          title={`${t('Scripts, logs and drafts the agent keeps outside the project')}\n${used}`}
        >
          <TreeCaret open={open} />
          <FilePenLine size={14} className="flex-none text-muted-foreground" />
          <span className="strong font-semibold text-foreground">{t('Scratchpad')}</span>
          <span
            className={`min-w-4 flex-none rounded-(--radius-xs) bg-fill px-1 text-center text-micro tabular-nums ${listing.full ? 'text-need' : 'text-muted-foreground'}`}
            aria-label={listing.count === 1 ? t('1 file') : t('{0} files', { 0: listing.count })}
          >
            {listing.count.toLocaleString()}
          </span>
          {listing.count > 0 && (
            <span
              className={`small text-caption min-w-0 overflow-hidden text-ellipsis ${listing.full ? 'text-need' : 'muted text-muted-foreground'}`}
            >
              {formatSize(listing.bytes)}
            </span>
          )}
        </Button>
        <Menu
          label={t('Scratchpad actions')}
          icon={<MoreHorizontal size={14} />}
          className={ICON_BUTTON_CLASS}
          align="end"
          items={folderItems}
        />
      </div>
      {open && (
        <div
          className={`${TREE_CHILDREN_CLASS} max-h-[38vh] overflow-y-auto pb-1 pr-[9px]`}
          style={{ '--tree-guide-left': '14px' } as CSSProperties}
        >
          {listing.full && (
            <p className="text-caption text-need py-1 pl-5 pr-2 leading-[1.45]" role="status">
              {t('The scratchpad is full ({0}). Its agent is told to clear room; delete files here to make some.', {
                0: used,
              })}
            </p>
          )}
          {listing.files.length === 0 ? (
            <p className="muted text-muted-foreground text-caption py-1 pl-5 pr-2 leading-[1.45]">
              {t('Empty. The agent puts helper scripts, logs, downloads and drafts here instead of the project.')}
            </p>
          ) : (
            listing.files.map((file) => (
              <Button
                key={file.path}
                variant="tree"
                data-path={`${SCRATCHPAD_REPO}:${file.path}`}
                className="tree-row [&:hover:not(:disabled)]:bg-hover [&:hover:not(:disabled)]:[border:none] flex items-center h-7 min-h-7 rounded-(--radius-s) gap-1.5 whitespace-nowrap w-full bg-transparent [border:none] p-[3px_8px_3px_20px] text-left justify-start text-foreground"
                title={`${file.path}\n${formatSize(file.bytes)} · ${new Date(file.modifiedAt).toLocaleString()}`}
                onClick={() => openFile(file, true)}
                onDoubleClick={() => openFile(file, false)}
                onContextMenu={(event) => {
                  setTarget(file)
                  context.onContextMenu(event)
                }}
                onKeyDown={(event) => {
                  setTarget(file)
                  context.onKeyDown(event)
                }}
              >
                <FileRowLabel
                  path={file.path}
                  name={visibleName(file.path.slice(file.path.lastIndexOf('/') + 1))}
                  dir={file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : undefined}
                  gutter={false}
                />
                <span className="ml-auto flex-none pl-2 text-micro tabular-nums text-muted-foreground">
                  {formatSize(file.bytes)} · {timeAgo(file.modifiedAt)}
                </span>
              </Button>
            ))
          )}
          {listing.count > listing.files.length && (
            <p className="muted text-muted-foreground text-caption py-1 pl-5">
              {t('Showing the newest {0} of {1} files.', {
                0: listing.files.length.toLocaleString(),
                1: listing.count.toLocaleString(),
              })}
            </p>
          )}
        </div>
      )}
      {pending && (
        <Dialog
          title={
            pending.kind === 'move'
              ? t('Move to project')
              : pending.kind === 'clear'
                ? t('Clear scratchpad?')
                : t('Delete permanently?')
          }
          confirmLabel={pending.kind === 'move' ? t('Move') : pending.kind === 'clear' ? t('Clear') : t('Delete')}
          danger={pending.kind !== 'move'}
          busy={busy}
          confirmDisabled={viewOnly || (pending.kind === 'move' && !pending.target.trim())}
          error={error}
          onCancel={() => {
            setPending(null)
            setError(null)
          }}
          onConfirm={() => void run()}
        >
          {pending.kind === 'clear' ? (
            <p>
              {t('All {0} files in the scratchpad will be deleted permanently. Its folder stays for the agent.', {
                0: listing.count,
              })}
            </p>
          ) : pending.kind === 'delete' ? (
            <>
              <p>{t('This item and its contents will be deleted permanently.')}</p>
              <pre className="confirm-paths max-h-[240px] overflow-auto p-2.5 rounded-(--radius-s) text-caption bg-fill">
                {pending.file.path}
              </pre>
            </>
          ) : (
            <>
              <p>{t('Moves it out of the scratchpad into the thread’s working folder.')}</p>
              {folders.length > 1 && (
                <Dropdown
                  label={t('Folder')}
                  value={pending.repoId}
                  options={folders.map((folder) => ({ value: folder.repoId, label: folder.repoName }))}
                  onChange={(repoId) => setPending({ ...pending, repoId })}
                />
              )}
              <label className="explorer-name-field [&_input]:w-full flex flex-col items-stretch">
                {t('Path in the working folder')}
                <Input
                  ref={targetInput}
                  readOnly={viewOnly}
                  value={pending.target}
                  maxLength={4096}
                  onChange={(event) => setPending({ ...pending, target: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !busy && pending.target.trim()) void run()
                  }}
                />
              </label>
            </>
          )}
        </Dialog>
      )}
    </div>
  )
}
