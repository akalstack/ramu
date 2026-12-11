import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import { Textarea } from '@/components/desktop-input'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Clock, Gauge, Pencil, X } from '@/icons'
import { limitedStartNote } from '@ramu/shared/chat/threadStatus'
import { ownPeak } from '@ramu/shared/providers/routing'
import type { AgentSettings, ParkedThread, Task } from '@ramu/shared/types'
import { Message, MessageContent } from '@/components/ui/message'
import { Button } from '@/components/desktop-button'
import { clampOverflows } from '@/components/clamped-text'
import { InlineAction } from '@/components/inline-action'
import { StatusGlyph } from '@/components/status-glyph'
import { helperModelLabel } from '@ramu/shared/chat/helperPresentation'
import { ordinal } from '@ramu/shared/i18n'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { Composer } from '../composer/Composer'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { useAppSettings } from '../settings/AppSettings'
import { useAccountUsage, useUsage, windowLabel } from '../settings/Usage'
import { useModelSets } from '../models/ModelSets'
import { AgentControls, providerName } from './AgentControls'
import { HostNotes } from './HostNotes'
import { MarkdownText } from './MarkdownText'
import { notifyError } from './Notifications'
import { UserBubble } from './UserBubble'

/** A thread's parked start, kept current as the host changes it; null once its agent started or when it never waited. */
export function useParkedThread(taskId: string) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'threads.parked', taskId),
    queryFn: () => call('threads.parked', taskId),
    retry: false,
  })
  const { refetch } = query
  useEffect(() => on('workspace:changed', () => void refetch()), [on, refetch])
  return query
}

/**
 * A thread whose agent has not started: it waits for room on its host, or for the thread it starts after. It reads as
 * queued work, not as a sent message: a status block says it waits, on what (a link to that thread) and the model it
 * starts with; under it the brief reads in full, with Edit to change it in place. The message box queues notes its
 * agent reads after the brief, each shown as queued, so the brief and the notes each have one way to change them.
 */
export function ParkedThreadView({ task, parked }: { task: Task; parked: ParkedThread }) {
  useLanguage()
  const { invoke } = useHost()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (label: string, call: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await call()
      return true
    } catch (error) {
      notifyError(errorText(error), label)
      return false
    } finally {
      setBusy(false)
    }
  }
  const send = async () => {
    const text = draft.trim()
    if (!text) return
    if (await act(t('Add to brief'), () => invoke('threads.queueParked', task.id, text))) setDraft('')
  }
  const changeSettings = (settings: AgentSettings) =>
    void act(t('Change model'), () => invoke('threads.editParked', task.id, { settings }))
  return (
    <div className="parked-thread flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex w-full max-w-(--chat-column-width) flex-col gap-5 px-4 py-6">
          <WaitingStatus parked={parked} />
          <BriefCard
            prompt={parked.prompt}
            busy={busy}
            onSave={(prompt) => act(t('Edit brief'), () => invoke('threads.editParked', task.id, { prompt }))}
          />
          {parked.messages.length > 0 && (
            <section className="flex flex-col gap-2" aria-label={t('Queued messages')}>
              <h2 className="m-0 text-caption font-medium text-muted-foreground">{t('Queued messages')}</h2>
              {parked.messages.map((message, index) => (
                <Message key={`${message.at}-${index}`} align="end">
                  <MessageContent className="max-w-[78%] items-end gap-1">
                    <UserBubble>
                      <span className="whitespace-pre-wrap">{message.text}</span>
                    </UserBubble>
                    <div className="flex items-center gap-1.5 text-caption text-muted-foreground">
                      <Clock size={12} className="flex-none" aria-hidden="true" />
                      <span>
                        {message.from
                          ? t('Queued · from “{0}”', { 0: message.from })
                          : t('Queued · sent when its agent starts')}
                      </span>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        disabled={busy}
                        aria-label={t('Drop this waiting message')}
                        title={t('Remove')}
                        onClick={() => void act(t('Remove'), () => invoke('threads.unqueueParked', task.id, index))}
                      >
                        <X size={12} />
                      </Button>
                    </div>
                  </MessageContent>
                </Message>
              ))}
            </section>
          )}
        </div>
      </div>
      <div className="flex-none pb-4">
        {parked.waiting.kind === 'room' && <HostNotes task={task} readOnly={false} />}
        <StartLimitNote settings={parked.settings} />
        <div className="mx-auto w-full max-w-(--chat-column-width) px-4 [&_.composer]:w-full">
          <Composer
            scopeId={task.id}
            value={draft}
            onChange={setDraft}
            onSubmit={send}
            disabled={busy}
            goals={false}
            placeholder={t('Queue a message. Its agent reads it after the brief when it starts.')}
            submitLabel="Queue message"
            controls={<AgentControls settings={parked.settings} onChange={changeSettings} disabled={busy} />}
          />
        </div>
      </div>
    </div>
  )
}

/**
 * What the thread waits for, at the top where it reads first: Waiting to start, the thread it starts after (a link that
 * opens it) or its place in line for room, and the model it starts with.
 */
function WaitingStatus({ parked }: { parked: ParkedThread }) {
  useLanguage()
  const ws = useWorkspace()
  const { settings, waiting } = parked
  const model = [
    settings.model ? '' : providerName(settings.provider),
    helperModelLabel({ name: '', model: settings.model, effort: settings.effort }, t),
  ]
    .filter(Boolean)
    .join(' · ')
  const after = waiting.kind === 'thread' ? waiting : null
  const openable = !!after && ws.tasks.some((entry) => entry.id === after.taskId)
  return (
    <section
      className="flex flex-col gap-1.5 rounded-(--radius-m) bg-card px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line-2)]"
      role="status"
      aria-label={t('Waiting to start')}
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusGlyph status="idle" label={null} />
        <span className="flex-1 truncate text-control font-medium text-foreground">{t('Waiting to start')}</span>
        {model && (
          <span className="min-w-0 truncate text-caption text-muted-foreground" title={t('The model it starts with')}>
            {model}
          </span>
        )}
      </div>
      <p className="m-0 pl-[22px] text-control text-muted-foreground [overflow-wrap:anywhere]">
        {after ? (
          <>
            {t('Starts after')}{' '}
            {openable ? (
              <InlineAction className="font-medium" title={t('Open thread')} onClick={() => ws.openTask(after.taskId)}>
                {after.title}
              </InlineAction>
            ) : (
              <span className="font-medium text-foreground">{after.title}</span>
            )}{' '}
            {t('is delivered or marked done, on its latest commit.')}
          </>
        ) : waiting.kind === 'room' && waiting.position ? (
          t('Waiting for room on this host · {0} in line', { 0: ordinal(waiting.position) })
        ) : (
          t('Waiting for room on this host. It starts by itself.')
        )}
      </p>
    </section>
  )
}

/** How tall the brief reads before Show more; a longer one fades at the bottom so the cut is visible. */
const BRIEF_HEIGHT = 320

/**
 * The brief the thread starts with: a document, full width, editable in place until the agent starts. A long one is
 * held to a height with a fade and Show more, never cut off silently.
 */
function BriefCard({
  prompt,
  busy,
  onSave,
}: {
  prompt: string
  busy: boolean
  onSave: (prompt: string) => Promise<boolean>
}) {
  useLanguage()
  const [editing, setEditing] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || open || editing !== null) return
    const measure = () => setOverflows(clampOverflows(el))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [prompt, open, editing])
  const save = (text: string) => void onSave(text.trim()).then((saved) => saved && setEditing(null))
  return (
    <section className="flex flex-col gap-2" aria-label={t('Brief')}>
      <div className="flex items-center gap-2">
        <h2 className="m-0 flex-1 text-caption font-medium text-muted-foreground">{t('Brief')}</h2>
        {editing === null && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(prompt)}>
            <Pencil size={14} /> {t('Edit brief')}
          </Button>
        )}
      </div>
      {editing === null ? (
        <div className="flex flex-col items-start">
          <div
            ref={box}
            className={cn(
              'relative w-full overflow-hidden',
              !open && overflows && '[mask-image:linear-gradient(to_bottom,black_calc(100%-48px),transparent)]',
            )}
            style={open ? undefined : { maxHeight: BRIEF_HEIGHT }}
          >
            <MarkdownText>{prompt}</MarkdownText>
          </div>
          {(overflows || open) && (
            <Button
              variant="ghost"
              size="xs"
              className="-ml-2 gap-1 font-normal"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? t('Show less') : t('Show more')}
              <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </Button>
          )}
        </div>
      ) : (
        <>
          <Textarea
            autoFocus
            aria-label={t('Brief')}
            className="max-h-[60vh] min-h-40"
            value={editing}
            onChange={(event) => setEditing(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setEditing(null)
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && editing.trim()) save(editing)
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={busy || !editing.trim() || editing.trim() === prompt}
              onClick={() => save(editing)}
            >
              {t('Save')}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

/**
 * The model a waiting thread starts with is at a usage limit: says so, and what the thread does if it still is once
 * there is room, under the place in line, as the phone does.
 */
function StartLimitNote({ settings }: { settings: AgentSettings }) {
  useLanguage()
  const selected = useUsage()
  const all = useAccountUsage()
  const { preferences } = useAppSettings()
  const { catalogs } = useModelSets()
  const peak = ownPeak(all.length ? all : selected, settings, preferences.providerBinaries, catalogs)
  if (peak?.status !== 'limited') return null
  const resets = peak.resetsAt
    ? new Date(peak.resetsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : null
  const [head, then] = limitedStartNote(peak, settings.autoFallback, windowLabel(peak).toLowerCase(), resets)
  return (
    <div
      className="mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-start gap-2 px-4 text-control text-need"
      role="status"
    >
      <Gauge size={14} className="mt-0.5 flex-none" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {t(head!.text, head!.values)}. {t(then!.text)}
      </span>
    </div>
  )
}
