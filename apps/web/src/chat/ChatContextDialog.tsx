import { useEffect, useState } from 'react'
import {
  contextKey,
  contextLabel,
  toggleContext,
  CHAT_CONTEXT_MAX,
  type ChatContextItem,
} from '@ramu/shared/chat/chatContext'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { START_CHIP_CLASS } from '@/components/button-classes'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { SearchField } from '@/components/search-field'
import { FolderClosed, FolderGit2, FolderPlus, Layers } from '@/icons'
import { LOCAL_HOST } from '../hosts'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { pickHostFolder } from '../workspace/addProject'
import { useWorkspaceOf } from '../workspace/workspace'

/** Rows from which finding one by name is quicker than looking. */
const SEARCH_FROM = 8

/** Changes a chat's context wherever its menu or details ask for it (see openChatContext). */
export function ChatContextHost() {
  const [target, setTarget] = useState<{ hostId: string; taskId: string } | null>(null)
  const [items, setItems] = useState<ChatContextItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let asked = 0
    const open = (event: Event) => {
      const next = (event as CustomEvent<{ hostId: string; taskId: string }>).detail
      const mine = ++asked
      setTarget(next)
      setItems(null)
      setError(null)
      void invokeOn(next.hostId, 'chats.context', next.taskId).then(
        (entries) => mine === asked && setItems(entries),
        (reason) => mine === asked && setError(errorText(reason)),
      )
    }
    window.addEventListener('ramu:chat-context', open)
    return () => window.removeEventListener('ramu:chat-context', open)
  }, [])
  if (!target) return null
  return (
    <ChatContextDialog
      key={`${target.hostId}:${target.taskId}:${items ? 'read' : 'reading'}`}
      hostId={target.hostId}
      items={items}
      problem={error}
      onClose={() => setTarget(null)}
      onSave={async (next) => {
        await invokeOn(target.hostId, 'chats.setContext', target.taskId, next)
      }}
    />
  )
}

/** The new chat's optional context: what is picked, and a click to change it. */
export function ChatContextChip({
  hostId,
  items,
  onChange,
}: {
  hostId: string
  items: ChatContextItem[]
  onChange: (items: ChatContextItem[]) => void
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const label = contextLabel(items, useWorkspaceOf(hostId)?.projects ?? [])
  return (
    <>
      <Button
        variant="ghost"
        className={START_CHIP_CLASS}
        aria-label={label ? `${t('Context')}: ${label}` : undefined}
        onClick={() => setOpen(true)}
      >
        <Layers size={13} /> <span className="chip-label">{label || t('Add context')}</span>
      </Button>
      {open && (
        <ChatContextDialog
          hostId={hostId}
          items={items}
          onClose={() => setOpen(false)}
          onSave={(next) => Promise.resolve(onChange(next))}
        />
      )}
    </>
  )
}

function ChatContextDialog({
  hostId,
  items,
  problem = null,
  onSave,
  onClose,
}: {
  hostId: string
  /** Null while it is being read. */
  items: ChatContextItem[] | null
  problem?: string | null
  onSave: (items: ChatContextItem[]) => Promise<void>
  onClose: () => void
}) {
  useLanguage()
  const repositories = useWorkspaceOf(hostId)?.projects ?? []
  const [chosen, setChosen] = useState<ChatContextItem[]>(items ?? [])
  // Folders stay listed after they are unticked, so a slip is one click to undo.
  const [folders, setFolders] = useState(() =>
    (items ?? []).flatMap((item) => (item.kind === 'folder' ? [item.path] : [])),
  )
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ticked = new Set(chosen.map(contextKey))
  const full = chosen.length >= CHAT_CONTEXT_MAX

  const addFolder = async () => {
    setError(null)
    try {
      // A native dialog would open on this machine, so another host is browsed in the app.
      const path =
        hostId === LOCAL_HOST ? await invokeOn(hostId, 'repos.pick', 'project') : await pickHostFolder(hostId)
      if (!path) return
      const known = repositories.find((project) => project.root === path)
      const item: ChatContextItem = known ? { kind: 'repository', id: known.id } : { kind: 'folder', path }
      if (!known) setFolders((current) => (current.includes(path) ? current : [...current, path]))
      setChosen((current) =>
        current.some((other) => contextKey(other) === contextKey(item)) ? current : [...current, item],
      )
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave(chosen)
      onClose()
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }
  const wanted = query.trim().toLowerCase()
  const rows = [
    ...folders.map((path) => ({
      item: { kind: 'folder', path } satisfies ChatContextItem,
      name: folderName(path),
      path,
      Icon: FolderClosed,
    })),
    ...repositories.map((project) => ({
      item: { kind: 'repository', id: project.id } satisfies ChatContextItem,
      name: project.name,
      path: project.root ?? '',
      Icon: FolderGit2,
    })),
  ].filter((row) => !wanted || row.name.toLowerCase().includes(wanted))

  return (
    <Dialog
      title={t('Project context')}
      confirmLabel={t('Save')}
      confirmDisabled={!items}
      busy={busy}
      error={error ?? problem}
      footerLeading={
        <Button
          variant="ghost"
          size="sm"
          className="mr-auto"
          disabled={!items || busy || full}
          onClick={() => void addFolder()}
        >
          <FolderPlus size={14} /> {t('Add folder…')}
        </Button>
      }
      onConfirm={() => void save()}
      onCancel={onClose}
    >
      <p className="m-0">{t('Ramu looks here first. Optional, and you can change it any time.')}</p>
      {folders.length + repositories.length >= SEARCH_FROM && (
        <SearchField value={query} onChange={setQuery} label={t('Search repositories and folders…')} />
      )}
      <div className="flex max-h-[min(50vh,420px)] flex-col gap-0.5 overflow-y-auto overscroll-contain">
        {rows.map(({ item, name, path, Icon }) => {
          const on = ticked.has(contextKey(item))
          return (
            <label
              key={contextKey(item)}
              className="flex min-h-[32px] cursor-default items-center gap-2.5 rounded-(--radius-s) p-[2px_6px] hover:bg-hover"
              title={path}
            >
              <Checkbox
                aria-label={name}
                checked={on}
                disabled={!items || busy || (full && !on)}
                onCheckedChange={() => setChosen((current) => toggleContext(current, item))}
              />
              <Icon size={14} className="flex-none text-muted-foreground" />
              <span className="flex-none max-w-[60%] truncate font-medium">{name}</span>
              <span className="min-w-0 truncate text-caption text-muted-foreground">{path}</span>
            </label>
          )
        })}
        {!rows.length && (
          <p className="m-0 p-[6px] text-muted-foreground">
            {wanted ? t('No matches') : t('No repositories yet. Add a folder.')}
          </p>
        )}
      </div>
    </Dialog>
  )
}
