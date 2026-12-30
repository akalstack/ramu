import { SCROLL_IN_MARGIN } from '@/components/scroll-in-margin'
import { useEffect, useState } from 'react'
import {
  contextKey,
  contextLabel,
  contextRows,
  editContext,
  knownContext,
  withEdit,
  CHAT_CONTEXT_MAX,
  type ChatContextItem,
  type ContextEdit,
} from '@ramu/shared/chat/chatContext'
import { listHasSearch } from '@ramu/shared/search/listSearch'
import { START_CHIP_CLASS } from '@/components/button-classes'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ProjectIcon } from '@/components/project-icon'
import { SearchField } from '@/components/search-field'
import { FolderClosed, FolderPlus, Layers } from '@/icons'
import { cachedDataOn } from '../dataQueries'
import { LOCAL_HOST } from '../hosts'
import { t, useLanguage } from '../i18n'
import { invoke, invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { pickHostFolder } from '../workspace/addProject'
import { HostProvider } from '../workspace/HostProvider'
import { useWorkspaceOf, useWorkspaceTask } from '../workspace/workspace'

type Target = { hostId: string; taskId: string }

/** Changes a chat's context wherever its menu or details ask for it (see openChatContext). */
export function ChatContextHost() {
  const [opening, setOpening] = useState<(Target & { id: number }) | null>(null)
  useEffect(() => {
    let id = 0
    const open = (event: Event) => setOpening({ ...(event as CustomEvent<Target>).detail, id: ++id })
    window.addEventListener('ramu:chat-context', open)
    return () => window.removeEventListener('ramu:chat-context', open)
  }, [])
  if (!opening) return null
  return (
    <SavedContextDialog
      key={opening.id}
      hostId={opening.hostId}
      taskId={opening.taskId}
      onClose={() => setOpening(null)}
    />
  )
}

/** One opening for a chat that exists: it shows at once what the window knows of the context, and asks the host. */
function SavedContextDialog({ hostId, taskId, onClose }: Target & { onClose: () => void }) {
  const task = useWorkspaceTask(hostId, taskId)
  const [items, setItems] = useState<ChatContextItem[] | null>(
    () => knownContext(task?.context) ?? cachedDataOn(hostId, 'chats.context', taskId) ?? null,
  )
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void invokeOn(hostId, 'chats.context', taskId).then(
      (entries) => live && setItems(entries),
      (reason) => live && setProblem(errorText(reason)),
    )
    return () => {
      live = false
    }
  }, [hostId, taskId])
  return (
    <ChatContextDialog
      hostId={hostId}
      items={items}
      problem={problem}
      onClose={onClose}
      onSave={async (edits) => {
        // Read first: the answer may not be here yet, or another device may have changed the list since.
        const held = await invokeOn(hostId, 'chats.context', taskId)
        await invokeOn(hostId, 'chats.setContext', taskId, editContext(held, edits))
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
          onSave={async (edits) => onChange(editContext(items, edits))}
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
  /** What the chat holds, as far as is known: the host's answer may replace it. Null while nothing is known. */
  items: ChatContextItem[] | null
  problem?: string | null
  /** Takes what the person changed, never the whole list, which may still be on its way. */
  onSave: (edits: ContextEdit[]) => Promise<void>
  onClose: () => void
}) {
  useLanguage()
  const repositories = useWorkspaceOf(hostId)?.projects ?? []
  // What it opened with keeps the order of the rows; null when nothing was known.
  const [opened] = useState(items)
  const [edits, setEdits] = useState<ContextEdit[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const held = items ?? []
  const chosen = editContext(held, edits)
  const ticked = new Set(chosen.map(contextKey))
  const full = chosen.length >= CHAT_CONTEXT_MAX

  const addFolder = async () => {
    setError(null)
    try {
      // A native dialog would open on this machine, so another host is browsed in the app.
      const path = hostId === LOCAL_HOST ? await invoke('repos.pick', 'project') : await pickHostFolder(hostId)
      if (!path) return
      const known = repositories.find((project) => project.root === path)
      const item: ChatContextItem = known ? { kind: 'repository', id: known.id } : { kind: 'folder', path }
      setEdits((current) => withEdit(current, item, true))
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave(edits)
      onClose()
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }
  const list = (search: string) => contextRows({ repositories, opened: opened ?? [], items: held, edits, search })
  const rows = list(query)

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
      {(!opened || listHasSearch(list('').length)) && (
        <SearchField value={query} onChange={setQuery} label={t('Search repositories and folders…')} />
      )}
      <div
        // With nothing known it takes its whole room from the start, so the folders the answer adds resize nothing.
        className={`flex ${opened ? 'max-h-[min(50vh,420px)]' : 'h-[min(50vh,420px)]'} flex-col gap-0.5 overflow-y-auto overscroll-contain ${SCROLL_IN_MARGIN}`}
      >
        <HostProvider hostId={hostId}>
          {rows.map(({ item, name, path }) => {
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
                  onCheckedChange={() => setEdits((current) => withEdit(current, item, !on))}
                />
                {item.kind === 'repository' ? (
                  <ProjectIcon project={{ id: item.id, name }} size={14} className="flex-none" />
                ) : (
                  <FolderClosed size={14} className="flex-none text-muted-foreground" />
                )}
                <span className="flex-none max-w-[60%] truncate font-medium text-foreground">{name}</span>
                {/* Cut at its start: the last folder is what tells two of them apart. */}
                <span className="min-w-0 truncate text-caption text-muted-foreground [direction:rtl]">
                  <bdi>{path}</bdi>
                </span>
              </label>
            )
          })}
        </HostProvider>
        {items && !rows.length && (
          <p className="m-0 p-[6px] text-muted-foreground">
            {query.trim() ? t('No matches') : t('No repositories yet. Add a folder.')}
          </p>
        )}
      </div>
    </Dialog>
  )
}
