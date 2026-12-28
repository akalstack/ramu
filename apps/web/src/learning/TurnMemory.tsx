import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { learnedInTurn, memoryItemKind, memoryRow, type MemoryRowItem } from '@ramu/shared/chat/memoryRow'
import { NO_MEMORY, turnMemory } from '@ramu/shared/chat/memoryUse'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import { fixesSkill, learningLine, reviewsForTurn, suggestionText, undoneText } from '@ramu/shared/learningReviews'
import type { AgentEvent, LearningJob, Memory } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Brain, Sparkles } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { TranscriptRow } from '../chat/TranscriptRow'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { invokerFor, invokeUncachedOn } from '../ipc'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { openMemoryNote } from '../connectors/openToolSettings'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'
import { useLearningSnapshot } from './learningQueries'
import { LearningReviewActions } from './LearningReviewActions'

type ToolResult = Extract<AgentEvent, { kind: 'tool-result' }>

const notesKey = (host: string) => ipcQueryKeyOn(host, 'memory.get')

/** The host's notes, read once for every row on screen and again when memory changes there. */
function useMemoryNotes(host: string, enabled: boolean): Memory[] | undefined {
  useEffect(() => {
    if (!enabled) return
    return onHostEvent(host, 'memory:changed', () => {
      void queryClient.invalidateQueries({ queryKey: notesKey(host) }, { cancelRefetch: false })
    })
  }, [host, enabled])
  return useQuery({
    queryKey: notesKey(host),
    queryFn: () => invokeUncachedOn(host, 'memory.get'),
    enabled,
  }).data?.memories
}

/** The work whose notes the row names: its events, and the message that started it. */
interface MemoryWork {
  /** The message that started the turn, which a "Not relevant" mark is made for. */
  user: ChatBlock | null
  items: readonly ChatBlock[]
  results: ReadonlyMap<string, ToolResult>
}

/**
 * What a turn did with the person's memory, as one row where its work ended: the notes it saved and used and what was
 * learned from it, each on a line of its own once opened. What waits for the person's approval is a card of its own
 * under it. Drawn from the turn's own events, so it is there with the turn's end; a title looked up later fills in place.
 */
export function TurnMemory({
  sessionId,
  sequences,
  here,
  work,
  memoryKey,
  readOnly = false,
}: {
  sessionId: string
  /** The numbers of the turn's events. */
  sequences: readonly number[]
  /** Whether what was learned at an event shows at this place in the turn. */
  here: (seq: number) => boolean
  /** Left out where only what was learned shows: above a steered message, and while the turn is still at work. */
  work?: MemoryWork
  /** Names the row in the conversation, so it stays open or closed as it was left. */
  memoryKey: string
  readOnly?: boolean
}) {
  useLanguage()
  const { id: host } = useHost()
  // Kept here rather than on each line, so closing the row does not forget them.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())
  const [kept, setKept] = useState<ReadonlyMap<string, number>>(new Map())
  const [said, setSaid] = useState('')
  const user = work?.user
  const items = work?.items
  const results = work?.results
  const { memory, request } = useMemo(() => {
    const events = (items ?? []).flatMap<AgentEvent>((block) => (block.kind === 'tools' ? block.tools : [block.event]))
    const opening = user?.kind === 'event' ? user.event : undefined
    return {
      memory: events.length
        ? turnMemory(
            events.filter((event) => !event.agentId),
            (id) => {
              const result = results?.get(id)
              return result && !result.running ? { text: result.summary, failed: result.isError } : undefined
            },
          )
        : NO_MEMORY,
      request: opening?.kind === 'user' ? visibleMessage(opening.text) : '',
    }
  }, [user, items, results])
  const jobs = useLearningSnapshot(host, true)?.jobs
  const { learned, waiting } = learnedInTurn(
    jobs ? reviewsForTurn(jobs, sessionId, sequences).filter((job) => here(job.seq)) : [],
  )
  const notes = useMemoryNotes(host, memory.used.length > 0 || memory.saved.length > 0)
  const row = memoryRow({ memory, learned, notes, done }, t)
  if (!row && !waiting.length && !said) return null
  const finish = (id: string, result: string) => {
    setDone((before) => new Set(before).add(id))
    setSaid(result)
  }
  return (
    <>
      {row && (
        <TranscriptRow
          label={t('Memory')}
          icon={<Brain />}
          title={row.title}
          note={row.note}
          holds={row.items.map((item) => item.title)}
          memoryKey={memoryKey}
          data-turn-memory=""
        >
          <ul className="m-0 flex w-full list-none flex-col p-0">
            {row.items.map((item) => (
              <MemoryItem
                key={`${item.kind}:${item.id}`}
                host={host}
                item={item}
                request={request}
                kept={kept.get(item.id) ?? 0}
                readOnly={readOnly}
                onDone={(result) => finish(item.id, result)}
                onUndone={(count) => {
                  setKept((before) => new Map(before).set(item.id, count))
                  setSaid(undoneText(count, t))
                }}
              />
            ))}
          </ul>
        </TranscriptRow>
      )}
      {waiting.map((job) => (
        <Suggestion key={job.id} host={host} job={job} readOnly={readOnly} onDone={setSaid} />
      ))}
      {/* Out of the flow, so it takes no room in the turn. There before anything is done, or its first words go unread. */}
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  )
}

/** Something learned that is saved only once the person applies it, on the card of what waits for them. */
function Suggestion({
  host,
  job,
  readOnly,
  onDone,
}: {
  host: string
  job: LearningJob
  readOnly: boolean
  onDone: (result: string) => void
}) {
  const line = learningLine(job)
  if (!line) return null
  const words = suggestionText(line, t)
  const title = fixesSkill(job) ? t('Skill fixed while in use: {0}', { 0: words }) : words
  return (
    <TranscriptRow
      label={title}
      icon={<Sparkles />}
      title={title}
      asks={!readOnly}
      ongoing={!readOnly}
      actions={
        <LearningReviewActions
          host={host}
          job={job}
          line={line}
          readOnly={readOnly}
          onDone={(action) => onDone(action === 'apply' ? t('Applied') : t('Dismissed'))}
        />
      }
    />
  )
}

/** One line of the opened row: what happened, to what, and its own action, whose result takes the action's place. */
function MemoryItem({
  host,
  item,
  request,
  kept,
  readOnly,
  onDone,
  onUndone,
}: {
  host: string
  item: MemoryRowItem
  request: string
  /** How many items Undo left alone because they changed since. */
  kept: number
  readOnly: boolean
  onDone: (result: string) => void
  onUndone: (kept: number) => void
}) {
  // The button pressed by keyboard is gone once it is done, so the focus moves to what it did.
  const line = useRef<HTMLLIElement>(null)
  const result = useRef<HTMLSpanElement>(null)
  const [acted, setActed] = useState(false)
  useEffect(() => {
    if (
      acted &&
      item.done &&
      (document.activeElement === document.body || line.current?.contains(document.activeElement))
    )
      result.current?.focus({ preventScroll: true })
  }, [acted, item.done])
  const status =
    item.kind === 'used'
      ? t('Marked not relevant')
      : item.kind === 'learned' && kept
        ? t('Undone, {0} kept', { 0: kept })
        : t('Undone')
  const outcome = item.done && (
    <span
      ref={result}
      tabIndex={-1}
      className="flex-none px-2 text-caption text-muted-foreground outline-none"
      title={kept ? undoneText(kept, t) : undefined}
    >
      {status}
    </span>
  )
  return (
    <li ref={line} className="flex min-h-7 min-w-0 items-center gap-2">
      <span className="w-15 flex-none text-caption text-(--text-3)">{memoryItemKind(item, t)}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {item.kind === 'learned' ? (
          <span className="min-w-0 truncate" title={item.title}>
            {item.title}
          </span>
        ) : (
          <Button
            variant="link"
            size="xs"
            className="min-w-0 shrink justify-start p-0 text-control font-normal text-foreground"
            title={item.title}
            onClick={() => openMemoryNote(host, item.id)}
          >
            <span className="min-w-0 truncate">{item.title}</span>
          </Button>
        )}
        {item.kind === 'learned' && fixesSkill(item.job) && (
          <span className="flex-none text-caption text-(--text-3)">{t('Fixed while in use')}</span>
        )}
      </span>
      {item.kind === 'learned' ? (
        <span className="flex flex-none items-center gap-1">
          <LearningReviewActions
            host={host}
            job={item.job}
            line={learningLine(item.job)!}
            about={item.title}
            readOnly={readOnly}
            onDone={(_, count) => {
              setActed(true)
              onUndone(count)
            }}
          />
          {outcome}
        </span>
      ) : (
        outcome || (
          <NoteAction
            host={host}
            item={item}
            request={request}
            readOnly={readOnly}
            onDone={() => {
              setActed(true)
              onDone(status)
            }}
          />
        )
      )}
    </li>
  )
}

/** Undo for a note the turn saved, Not relevant for one it used. */
function NoteAction({
  host,
  item,
  request,
  readOnly,
  onDone,
}: {
  host: string
  item: Exclude<MemoryRowItem, { kind: 'learned' }>
  request: string
  readOnly: boolean
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const used = item.kind === 'used'
  const label = used ? t('Not relevant') : t('Undo')
  const press = () => {
    const invoke = invokerFor(host)
    setBusy(true)
    void (used ? invoke('memory.notRelevant', item.id, request) : invoke('memory.undoChange', item.id))
      .then(onDone, (error) => notifyError(errorText(error), 'Memory'))
      .finally(() => setBusy(false))
  }
  return (
    <Button
      size="xs"
      variant="ghost"
      className="flex-none"
      disabled={readOnly || busy || (used && !request)}
      aria-label={t('{0}: {1}', { 0: label, 1: item.title })}
      title={
        used
          ? t('Rank this note lower for requests like this one')
          : item.change === 'added'
            ? t('Archive this new note')
            : t('Put back the text it had before')
      }
      onClick={press}
    >
      {label}
    </Button>
  )
}
