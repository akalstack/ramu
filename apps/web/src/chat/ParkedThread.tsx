import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock, Gauge, GitBranch, Pencil, X } from '@/icons'
import { limitedStartNote } from '@ramu/shared/chat/threadStatus'
import { ownPeak } from '@ramu/shared/providers/routing'
import type { AgentSettings, ParkedThread, Task } from '@ramu/shared/types'
import { Message, MessageContent } from '@/components/ui/message'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { Composer } from '../composer/Composer'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { useAppSettings } from '../settings/AppSettings'
import { useAccountUsage, useUsage, windowLabel } from '../settings/Usage'
import { useModelSets } from '../models/ModelSets'
import { AgentControls } from './AgentControls'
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
 * A thread whose agent has not started: it waits for room on its host, or for the thread it starts after. The person
 * reads and edits its brief and the model it starts with, sees its place in line with Start now, and messages it: each
 * message waits with the brief, shown as queued, and the agent reads them together when it starts.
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
        <div className="mx-auto flex w-full max-w-(--chat-column-width) flex-col gap-4 px-4 py-6">
          <BriefCard
            prompt={parked.prompt}
            busy={busy}
            onSave={(prompt) => act(t('Edit brief'), () => invoke('threads.editParked', task.id, { prompt }))}
          />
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
                    className="text-muted-foreground"
                    disabled={busy}
                    aria-label={t('Remove queued message')}
                    title={t('Remove')}
                    onClick={() => void act(t('Remove'), () => invoke('threads.unqueueParked', task.id, index))}
                  >
                    <X size={12} />
                  </Button>
                </div>
              </MessageContent>
            </Message>
          ))}
        </div>
      </div>
      <div className="flex-none pb-4">
        {parked.waiting.kind === 'thread' ? (
          <div
            className="mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-center gap-2 px-4 text-control text-muted-foreground"
            role="status"
          >
            <GitBranch size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {t('Starts once “{0}” has stopped, on its latest commit', { 0: parked.waiting.title })}
            </span>
          </div>
        ) : (
          <HostNotes task={task} readOnly={false} />
        )}
        <StartLimitNote settings={parked.settings} />
        <div className="mx-auto w-full max-w-(--chat-column-width) px-4 [&_.composer]:w-full">
          <Composer
            scopeId={task.id}
            value={draft}
            onChange={setDraft}
            onSubmit={send}
            disabled={busy}
            goals={false}
            placeholder={t('Add to its brief. Its agent reads this when it starts.')}
            submitLabel="Add to brief"
            controls={<AgentControls settings={parked.settings} onChange={changeSettings} disabled={busy} />}
          />
        </div>
      </div>
    </div>
  )
}

/** The brief the thread starts with, readable as its first message and editable in place until the agent starts. */
function BriefCard({
  prompt,
  busy,
  onSave,
}: {
  prompt: string
  busy: boolean
  onSave: (prompt: string) => Promise<boolean>
}) {
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <section
      className="flex flex-col gap-2 rounded-(--radius-m) bg-card p-3 shadow-[inset_0_0_0_1px_var(--line-2)]"
      aria-label={t('Brief')}
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 text-caption font-medium text-muted-foreground">{t('Brief')}</span>
        {editing === null && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(prompt)}>
            <Pencil size={14} /> {t('Edit')}
          </Button>
        )}
      </div>
      {editing === null ? (
        <MarkdownText className="max-h-[50vh] overflow-auto">{prompt}</MarkdownText>
      ) : (
        <>
          <Textarea
            autoFocus
            aria-label={t('Brief')}
            className="max-h-[50vh] min-h-32"
            value={editing}
            onChange={(event) => setEditing(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setEditing(null)
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && editing.trim())
                void onSave(editing.trim()).then((saved) => saved && setEditing(null))
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={busy || !editing.trim() || editing.trim() === prompt}
              onClick={() => void onSave(editing.trim()).then((saved) => saved && setEditing(null))}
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
