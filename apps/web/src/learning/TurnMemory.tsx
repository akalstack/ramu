import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { savedLine, turnMemory, usedLine, type MemoryNoteRef, type SavedMemoryNote } from '@ramu/shared/chat/memoryUse'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import type { AgentEvent, Memory } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Brain } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { invokerFor, invokeUncachedOn } from '../ipc'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { openMemoryNote } from '../settings/memoryFocus'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'

type ToolResult = Extract<AgentEvent, { kind: 'tool-result' }>

const memoryKey = (host: string) => ipcQueryKeyOn(host, 'memory.get')

/** The host's notes, read once for every chip on screen and again when memory changes there. */
function useMemoryNotes(host: string, enabled: boolean): Memory[] | undefined {
  useEffect(() => {
    if (!enabled) return
    return onHostEvent(host, 'memory:changed', () => {
      void queryClient.invalidateQueries({ queryKey: memoryKey(host) }, { cancelRefetch: false })
    })
  }, [host, enabled])
  return useQuery({
    queryKey: memoryKey(host),
    queryFn: () => invokeUncachedOn(host, 'memory.get'),
    enabled,
  }).data?.memories
}

/**
 * The quiet lines at the end of a turn's work naming the person's notes it used and saved: one line each, a count when
 * there are several. Each opens the notes, to read one in Memory, mark it not relevant, or undo a save. The lines are
 * drawn from the turn's own events, so they are there with the turn's end; a title looked up later fills in place.
 */
export function TurnMemory({
  user,
  items,
  results,
  readOnly,
}: {
  /** The message that started the turn, which a "Not relevant" mark is made for. */
  user: ChatBlock | null
  items: readonly ChatBlock[]
  results: ReadonlyMap<string, ToolResult>
  readOnly?: boolean
}) {
  useLanguage()
  const { id: host } = useHost()
  const { memory, request } = useMemo(() => {
    const events = items.flatMap<AgentEvent>((block) =>
      block.kind === 'tools' ? block.tools : block.event.agentId ? [] : [block.event],
    )
    const opening = user?.kind === 'event' ? user.event : undefined
    return {
      memory: turnMemory(
        events.filter((event) => !event.agentId),
        (id) => {
          const result = results.get(id)
          return result && !result.running ? { text: result.summary, failed: result.isError } : undefined
        },
      ),
      request: opening?.kind === 'user' ? visibleMessage(opening.text) : '',
    }
  }, [user, items, results])
  const shown = memory.used.length > 0 || memory.saved.length > 0
  const notes = useMemoryNotes(host, shown)
  if (!shown) return null
  const note = (id: string) => notes?.find((m) => m.id === id)
  const used = memory.used.map((ref) => ({ ...ref, title: ref.title ?? note(ref.id)?.title }))
  return (
    <>
      {used.length > 0 && (
        <MemoryLine label={usedLine(used, t)}>
          {used.map((ref) => (
            <UsedNote key={ref.id} host={host} note={ref} memory={note(ref.id)} request={request} readOnly={readOnly} />
          ))}
        </MemoryLine>
      )}
      {memory.saved.length > 0 && (
        <MemoryLine label={savedLine(memory.saved, t)}>
          {memory.saved.map((saved) => (
            <SavedNote key={saved.id} host={host} note={saved} memory={note(saved.id)} readOnly={readOnly} />
          ))}
        </MemoryLine>
      )}
    </>
  )
}

/** One line, one height whatever it says: the words are cut to the line rather than wrapping when a title fills in. */
function MemoryLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={t('Memory')} className="turn-memory flex h-6 min-w-0 items-center">
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              className="min-w-0 max-w-full gap-1.5 px-1 -ml-1 font-normal text-caption text-muted-foreground hover:text-foreground"
            />
          }
        >
          <Brain size={12} className="flex-none" aria-hidden />
          <span className="min-w-0 truncate">{label}</span>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={6} className="w-[min(420px,calc(100vw-16px))] gap-0 p-1">
          <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** A note in the popover: its title opens it in Memory, its text is a short excerpt, and one action sits beside it. */
function NoteRow({
  host,
  id,
  title,
  memory,
  status,
  action,
}: {
  host: string
  id: string
  title: string
  memory: Memory | undefined
  /** What was done to it from here, said where its action was, so the row keeps its size. */
  status: string | null
  action: React.ReactNode
}) {
  return (
    <li className="flex min-w-0 items-start gap-2 rounded-(--radius-s) px-2 py-1.5">
      <div className="flex min-w-0 flex-1 flex-col">
        <Button
          variant="link"
          size="xs"
          className="h-auto min-w-0 justify-start p-0 text-left text-control text-foreground"
          onClick={() => openMemoryNote(host, id)}
        >
          <span className="min-w-0 truncate">{title}</span>
        </Button>
        {memory && <span className="line-clamp-2 text-caption text-muted-foreground">{memory.content}</span>}
      </div>
      <div className="flex h-6 flex-none items-center">
        {status ? <span className="text-caption text-muted-foreground">{status}</span> : action}
      </div>
    </li>
  )
}

function useAction(host: string) {
  const [busy, setBusy] = useState(false)
  const run = (work: (invoke: ReturnType<typeof invokerFor>) => Promise<unknown>, done: () => void) => {
    setBusy(true)
    void work(invokerFor(host))
      .then(done, (error) => notifyError(errorText(error), 'Memory'))
      .finally(() => setBusy(false))
  }
  return { busy, run }
}

function UsedNote({
  host,
  note,
  memory,
  request,
  readOnly,
}: {
  host: string
  note: MemoryNoteRef
  memory: Memory | undefined
  request: string
  readOnly?: boolean
}) {
  const [marked, setMarked] = useState(false)
  const { busy, run } = useAction(host)
  return (
    <NoteRow
      host={host}
      id={note.id}
      title={note.title ?? t('A note no longer in memory')}
      memory={memory}
      status={marked ? t('Marked not relevant') : null}
      action={
        <Button
          size="xs"
          variant="ghost"
          disabled={readOnly || busy || !request}
          title={t('Rank this note lower for requests like this one')}
          onClick={() =>
            run(
              (invoke) => invoke('memory.notRelevant', note.id, request),
              () => setMarked(true),
            )
          }
        >
          {t('Not relevant')}
        </Button>
      }
    />
  )
}

function SavedNote({
  host,
  note,
  memory,
  readOnly,
}: {
  host: string
  note: SavedMemoryNote
  memory: Memory | undefined
  readOnly?: boolean
}) {
  const [undone, setUndone] = useState(false)
  const { busy, run } = useAction(host)
  // A note this turn added and the person has since archived is undone too, whichever device they did it from.
  const gone = undone || (note.change === 'added' && memory?.status === 'archived')
  return (
    <NoteRow
      host={host}
      id={note.id}
      title={memory?.title ?? note.title}
      memory={memory}
      status={gone ? t('Undone') : null}
      action={
        <Button
          size="xs"
          variant="ghost"
          disabled={readOnly || busy}
          title={note.change === 'added' ? t('Archive this new note') : t('Put back the text it had before')}
          onClick={() =>
            run(
              (invoke) => invoke('memory.undoChange', note.id),
              () => setUndone(true),
            )
          }
        >
          {t('Undo')}
        </Button>
      }
    />
  )
}
