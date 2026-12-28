import { isConversation } from '@ramu/shared/chat/conversations'
import { ProjectMark } from '@/components/project-mark'
import { openThread } from '../navigation/openThread'
import { searchableChats } from './chatSearch'
import { t, useLanguage } from '../i18n'
import { Dialog, DialogContent, DialogTitle } from '@/components/dialog'
import { Sparkles, ThreadGlyph, User } from '@/icons'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChatSearchHit, Task } from '@ramu/shared/types'
import { threadMatches } from '@ramu/shared/donePages'
import { threadListOptions, threadTime, type DoneCursor } from '@ramu/shared/doneThreads'
import { appendPage } from '@ramu/shared/paging'
import { useHost } from '../workspace/HostProvider'
import { timeAgo } from '../Menu'
import { SearchInput } from '../SearchInput'
import { useWorkspace } from '../workspace/workspace'
import { ProviderIcon } from '../models/ProviderIcon'
import { Checkbox } from '@/components/desktop-checkbox'
import { InlineAction } from '@/components/inline-action'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { showArchivedThreads } from '../work/showArchivedThreads'

/** Case-insensitive matches of `query` in `text`, wrapped in <mark>. */
function marked(text: string, query: string): ReactNode {
  const needle = query.trim().toLowerCase()
  if (!needle) return text
  const parts: ReactNode[] = [],
    lower = text.toLowerCase()
  let from = 0
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push(<mark key={at}>{text.slice(at, at + needle.length)}</mark>)
    from = at + needle.length
  }
  parts.push(text.slice(from))
  return parts
}

const named = (task: Task, needle: string) => task.title.toLowerCase().includes(needle)

type Result = { key: string; task: Task; hit?: ChatSearchHit }

/** Message hits read at a time, and how near the end of the list the next page starts loading. */
const MESSAGE_PAGE = 40
const LOAD_AHEAD = 200
/** Matching threads shown first, and added by each Show more threads. */
const THREADS = 20
/** Before every finished thread, so a host's search starts at the newest. */
const NEWEST: DoneCursor = { doneAt: Number.MAX_SAFE_INTEGER, id: '' }

/**
 * Search chats, like Codex: chat titles match as you type, and from two characters on, the text of every
 * conversation (your messages and the agent's replies). Opening a message match also finds it in the chat.
 */
export function SearchChats({ onClose }: { onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [query, setQuery] = useState('')
  // Archived threads are in no list; they join the results only when asked.
  const [includeArchived, setIncludeArchived] = useState(false)
  const [hits, setHits] = useState<ChatSearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const needle = query.trim().toLowerCase()

  // Where the host's next page of message hits starts; scrolling to the end of the list reads it.
  const [next, setNext] = useState<string | null>(null)
  const loadingMore = useRef(false)
  const page = (cursor: string | null) =>
    invoke('agent.searchMessagesPage', needle, cursor, MESSAGE_PAGE).catch(async (error: unknown) => {
      // A host too old to page answers its first page the old way, with nothing after it.
      if (cursor) throw error
      return { items: await invoke('agent.searchMessages', needle), next: null }
    })
  useEffect(() => {
    setNext(null)
    if (needle.length < 2) {
      setHits([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(
      () =>
        void page(null).then(
          (found) => {
            if (!cancelled) {
              setHits(found.items)
              setNext(found.next)
              setLoading(false)
            }
          },
          () => {
            if (!cancelled) {
              setHits([])
              setLoading(false)
            }
          },
        ),
      150,
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [needle, invoke] by design; `page` reads them
  }, [needle, invoke])
  const latestNeedle = useRef(needle)
  latestNeedle.current = needle
  // Threads finished long ago stay on the host, which finds them by title and project; the ones it finds join
  // this window's own and match like the rest. `next` is null once it has no more.
  const [older, setOlder] = useState<{ needle: string; next: DoneCursor | null }>({ needle: '', next: null })
  const [shown, setShown] = useState(THREADS)
  const [loadingThreads, setLoadingThreads] = useState(false)
  const findOlder = async (cursor: DoneCursor) => {
    const found = await ws.readDone(cursor, THREADS, { list: 'all', query: needle })
    if (needle !== latestNeedle.current) return
    const last = found.tasks.at(-1)
    setOlder({ needle, next: found.remaining !== 0 && last ? last : null })
  }
  useEffect(() => {
    setShown(THREADS)
    if (needle.length < 2) return
    const timer = setTimeout(() => void findOlder(NEWEST).catch(() => {}), 150)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per search; `findOlder` reads it
  }, [needle, invoke])
  const loadMore = () => {
    if (!next || loadingMore.current) return
    const asked = needle
    loadingMore.current = true
    void page(next)
      .then((found) => {
        if (asked !== latestNeedle.current) return
        setHits((shown) => appendPage(shown, found.items, (hit) => `${hit.sessionId}:${hit.seq}`))
        setNext(found.next)
      })
      .catch(() => {})
      .finally(() => {
        loadingMore.current = false
      })
  }

  // A thread with a matching message that this window does not hold is read from the host, so its messages show too.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    const missing = [...new Set(hits.map((hit) => hit.taskId))].filter(
      (id) => !asked.current.has(id) && !ws.tasks.some((task) => task.id === id),
    )
    if (!missing.length) return
    for (const id of missing) asked.current.add(id)
    const wanted = new Set(missing)
    void invoke('tasks.list', { ...threadListOptions(missing), recentDone: 0 }).then(
      (listed) => listed.filter((task) => wanted.has(task.id)).forEach((task) => ws.showTask(task)),
      () => missing.forEach((id) => asked.current.delete(id)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs as hits arrive; the threads held then decide
  }, [hits, invoke])

  const tasks = useMemo(() => new Map(ws.tasks.map((task) => [task.id, task])), [ws.tasks])
  const projectName = (task: Task) => ws.projects.find((project) => project.id === task.projectId)?.name
  const matching = useMemo(
    () =>
      needle
        ? searchableChats(ws.tasks, includeArchived)
            .filter((task) => threadMatches(task, projectName(task), needle))
            // A thread named like this comes before the threads of a project named like it.
            .sort((a, b) => Number(named(b, needle)) - Number(named(a, needle)) || threadTime(b) - threadTime(a))
        : searchableChats(ws.tasks)
            .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
            .slice(0, 8),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `projectName` reads the projects
    [ws.tasks, ws.projects, needle, includeArchived],
  )
  const chats: Result[] = matching.slice(0, shown).map((task) => ({ key: `chat:${task.id}`, task }))
  const moreThreads = !!needle && (matching.length > shown || (older.needle === needle && !!older.next))
  const showMoreThreads = () => {
    if (loadingThreads) return
    const more = () => setShown((count) => count + THREADS)
    if (matching.length >= shown + THREADS || older.needle !== needle || !older.next) return more()
    setLoadingThreads(true)
    void findOlder(older.next)
      .then(more, () => {})
      .finally(() => setLoadingThreads(false))
  }
  // At most three matches per chat, so one long conversation doesn't bury the rest.
  const messages: Result[] = useMemo(() => {
    const perTask = new Map<string, number>()
    return hits.flatMap((hit) => {
      const task = tasks.get(hit.taskId),
        count = perTask.get(hit.taskId) ?? 0
      if (!task || count >= 3 || (!includeArchived && isArchivedThread(task))) return []
      perTask.set(hit.taskId, count + 1)
      return [{ key: `message:${hit.sessionId}:${hit.seq}`, task, hit }]
    })
  }, [hits, tasks, includeArchived])
  const results = [...chats, ...messages]
  useEffect(() => setSelected(0), [needle])
  // Moving onto the last row, or scrolling near the end, reads the next page of message hits.
  useEffect(() => {
    if (selected >= results.length - 1) loadMore()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the selection moves
  }, [selected])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const open = (result: Result) => {
    onClose()
    openThread(ws, result.task.id)
    if (!result.hit) return
    ws.openView(result.task.id, { kind: 'agent', sessionId: result.hit.sessionId })
    const query = needle
    setTimeout(() => window.dispatchEvent(new CustomEvent('ramu:find-in-chat', { detail: { query } })), 350)
  }

  const row = (result: Result, index: number) => {
    const { task, hit } = result
    const where = [projectName(task), isArchivedThread(task) ? t('Archived') : undefined, timeAgo(task.lastActiveAt)]
      .filter(Boolean)
      .join(' · ')
    const lead = task.providers?.at(-1)
    return (
      <div
        key={result.key}
        id={`chat-search-${index}`}
        role="option"
        aria-selected={index === selected}
        className={`chat-search-row [&.message]:items-start [&.message_.palette-icon]:mt-0.5 [&[aria-selected='true']]:bg-accent [&_mark]:bg-transparent [&_mark]:text-brand [&_mark]:font-semibold flex items-center gap-2.5 min-h-[34px] p-[6px_10px] rounded-(--radius-s) cursor-default text-control${hit ? ' message' : ''}`}
        onMouseMove={() => setSelected(index)}
        onClick={() => open(result)}
      >
        <span className="palette-icon text-muted-foreground flex flex-none">
          {!hit ? (
            isConversation(task) ? (
              <ProjectMark task={task} size={15} />
            ) : (
              <ThreadGlyph size={15} />
            )
          ) : hit.role === 'user' ? (
            <User size={15} />
          ) : lead ? (
            <ProviderIcon provider={lead} size={15} />
          ) : (
            <Sparkles size={15} />
          )}
        </span>
        {hit ? (
          <span className="chat-search-text flex flex-col gap-0.5 min-w-0 flex-1">
            <span className="chat-search-snippet text-foreground overflow-hidden [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical] leading-[1.45]">
              {marked(hit.snippet, needle)}
            </span>
            <span className="chat-search-meta text-muted-foreground text-caption overflow-hidden text-ellipsis whitespace-nowrap">
              {task.title}
              {where && ` · ${where}`}
            </span>
          </span>
        ) : (
          <>
            <span className="palette-label [&_mark]:bg-transparent [&_mark]:text-brand [&_mark]:font-semibold flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
              {marked(task.title, needle)}
            </span>
            <span className="palette-detail text-caption text-muted-foreground whitespace-nowrap">{where}</span>
          </>
        )}
      </div>
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        className="palette [[data-slot='dialog-content']&]:block [[data-slot='dialog-content']&]:p-0 [[data-slot='dialog-content']&]:max-w-[none] [[data-slot='dialog-content']&]:gap-0 [[data-slot='dialog-content']&]:w-[min(640px,_calc(100vw_-_48px))] [[data-slot='dialog-content']&]:top-[12vh]! [[data-slot='dialog-content']&]:[translate:-50%_0]! [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [border:0] [box-shadow:var(--shadow-float),_var(--float-highlight)] [&_[data-slot='command']]:p-1.5 [&_[data-slot='command-input-wrapper']]:p-[2px_2px_6px] [&_[data-slot='command-input']]:text-chat [&_[data-slot='command-input']]:[border:0] [&_[data-slot='command-input']]:[box-shadow:none] [&_[data-slot='command-input']]:[outline:0] [&_[data-slot='command-input']]:bg-transparent [&_[data-slot='command-input']]:p-0 [&_[data-slot='command-input']]:min-h-0 [&_[data-slot='command-input']]:h-full [&_[data-slot='command-item']]:gap-2.5 [&_[data-slot='command-item']]:min-h-8 [&_[data-slot='command-item']]:pt-1 [&_[data-slot='command-item']]:pb-1 [&_[data-slot='command-item']]:rounded-(--radius-s) [&_[data-slot='command-item'][data-selected='true']]:bg-accent [&_[data-slot='command-item'][data-selected='true']]:text-foreground [&_.palette-icon]:flex [&_.palette-icon]:flex-none [&_.palette-icon]:text-muted-foreground [&_[data-slot='command-item'][data-selected='true']_.palette-icon]:text-brand [&_.palette-label]:flex-1 [&_.palette-label]:min-w-0 [&_.palette-label]:overflow-hidden [&_.palette-label]:text-ellipsis [&_.palette-label]:whitespace-nowrap [&_.palette-label_mark]:bg-transparent [&_.palette-label_mark]:text-brand [&_.palette-label_mark]:font-semibold [&_[data-slot='command-shortcut']]:ml-auto [&_[data-slot='command-shortcut']]:pl-3 [&_[data-slot='command-shortcut']]:whitespace-nowrap [&_[data-slot='command-shortcut']]:text-caption [&_[data-slot='command-shortcut']]:tracking-[0] [&_[data-slot='command-input']:focus]:[border:0] [&_[data-slot='command-input']:focus]:[box-shadow:none] [&_[data-slot='command-input']:focus]:[outline:0] [&_[data-slot='command-input']:focus]:bg-transparent [&_[data-slot='command-input']:focus]:p-0 [&_[data-slot='command-input']:focus]:min-h-0 [&_[data-slot='command-input']:focus]:h-full [&_[data-slot='command-input']:focus-visible]:[border:0] [&_[data-slot='command-input']:focus-visible]:[box-shadow:none] [&_[data-slot='command-input']:focus-visible]:[outline:0] [&_[data-slot='command-input']:focus-visible]:bg-transparent [&_[data-slot='command-input']:focus-visible]:p-0 [&_[data-slot='command-input']:focus-visible]:min-h-0 [&_[data-slot='command-input']:focus-visible]:h-full [&_[data-slot='command-input-wrapper']_[data-slot='input-group-addon']]:pl-[9px]! [&_[data-slot='command-input-wrapper']_[data-slot='input-group-addon']]:pr-0 [&_[data-slot='command-input-wrapper']_[data-slot='command-input']]:pl-2.5 w-[min(640px,_calc(100vw_-_48px))] bg-card overflow-hidden [animation:pop_0.14s_var(--ease)] rounded-(--radius-m) chat-search-dialog flex flex-col max-h-[min(560px,_calc(100vh_-_120px))]"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">{t('Search projects and threads')}</DialogTitle>
        <div className="chat-search-field p-[10px_10px_6px] flex-none">
          <SearchInput
            autoFocus
            maxLength={200}
            aria-label={t('Search projects and threads')}
            aria-controls="chat-search-results"
            aria-activedescendant={results.length ? `chat-search-${selected}` : undefined}
            placeholder={t('Search projects, threads and messages…')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setSelected((value) => Math.min(value + 1, results.length - 1))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setSelected((value) => Math.max(value - 1, 0))
              } else if (event.key === 'Enter' && results[selected]) {
                event.preventDefault()
                open(results[selected]!)
              }
            }}
          />
          <div className="flex items-center justify-between gap-2 pt-2 text-caption text-muted-foreground">
            <label className="flex items-center gap-2">
              <Checkbox checked={includeArchived} onCheckedChange={(checked) => setIncludeArchived(checked === true)} />
              {t('Include archived')}
            </label>
            <InlineAction
              tone="muted"
              onClick={() => {
                onClose()
                showArchivedThreads()
              }}
            >
              {t('Archived projects and threads')}
            </InlineAction>
          </div>
        </div>
        <div
          className="chat-search-results flex-1 min-h-0 overflow-y-auto p-[0_6px_6px]"
          id="chat-search-results"
          role="listbox"
          aria-label={t('Search results')}
          ref={list}
          onScroll={(event) => {
            const el = event.currentTarget
            if (el.scrollHeight - el.scrollTop - el.clientHeight < LOAD_AHEAD) loadMore()
          }}
        >
          {chats.length > 0 && (
            <div className="chat-search-heading p-[10px_10px_4px] text-muted-foreground text-caption font-medium">
              {needle ? t('Projects and threads') : t('Recent projects and threads')}
            </div>
          )}
          {chats.map((result, index) => row(result, index))}
          {moreThreads && (
            <div className="px-2.5 py-1.5">
              <InlineAction tone="muted" disabled={loadingThreads} onClick={showMoreThreads}>
                {t('Show more threads')}
              </InlineAction>
            </div>
          )}
          {messages.length > 0 && (
            <div className="chat-search-heading p-[10px_10px_4px] text-muted-foreground text-caption font-medium">
              {t('Messages')}
            </div>
          )}
          {messages.map((result, index) => row(result, chats.length + index))}
          {!results.length && (
            <p className="chat-search-empty m-0 p-[18px_10px] text-center text-control muted text-muted-foreground">
              {loading
                ? t('Searching…')
                : needle
                  ? t('No projects, threads or messages match.')
                  : t('No projects or threads yet')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
