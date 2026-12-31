import { useEffect, useState, type ReactNode } from 'react'
import { Textarea } from '@/components/desktop-input'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { cn } from 'cn'
import { DropOverlay } from '@/components/drop-overlay'
import { Clock, Gauge, PenLine, X } from '@/icons'
import { limitedStartNote, roomAction } from '@ramu/shared/chat/threadStatus'
import { limitMoves } from '@ramu/shared/chat/startLimit'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import { ownPeak } from '@ramu/shared/providers/routing'
import type { AgentSettings, Attachment, FileContext, MessageOrigin, ParkedThread, Task } from '@ramu/shared/types'
import { messageSender } from '@ramu/shared/chat/messageSender'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { Composer } from '../composer/Composer'
import { withChatAppQuote } from '@ramu/shared/chat/chatAppQuote'
import { Attachments } from '../composer/Attachments'
import { parkedDraftKey } from '../composer/parkedDraft'
import { uploadsSettled } from '../composer/uploads'
import { isAttachmentList } from '../composer/pendingAttachments'
import { useChatDrop } from '../composer/useChatDrop'
import { useJsonDraft } from '../composer/useJsonDraft'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { useAppSettings } from '../settings/AppSettings'
import { useAccountUsage, useUsage, windowLabel } from '../settings/Usage'
import { useModelSets } from '../models/ModelSets'
import { AgentControls } from './AgentControls'
import { ComposerStack } from '../composer/ComposerStack'
import { UnstartedThreadStrip } from '../needs-you/ThreadStateStrip'
import { notifyError } from './Notifications'
import { UserMessage } from '../views/agent/components/UserMessage'
import { RamuEventRow } from '../views/agent/components/RamuEventRow'
import { openNearbyModels, SetUpFallback } from '../models/LimitMove'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { LimitMoves } from '../views/agent/components/LimitMoves'
import { ThreadMessageCard } from '../views/agent/components/StartedThreads'
import { composerInset } from '../views/agent/lib/composerInset'
import { COMPOSER_OVER_CLASS, TRANSCRIPT_COLUMN_CLASS, TRANSCRIPT_VIEWPORT_CLASS } from '../views/agent/styles'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'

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
 * the conversation it becomes: the first message as the person's bubble (or, written by a chat or thread, as an
 * incoming message), a quiet line belonging to it saying it sends when the thread starts and what it waits for, and each
 * message queued after it the same way. The first message edits in place with the usual pencil; the message box
 * queues more. Once its agent starts, the transcript draws the same rows, so nothing moves.
 */
export function ParkedThreadView({ task, parked }: { task: Task; parked: ParkedThread }) {
  useLanguage()
  const { invoke, id: host } = useHost()
  const client = useQueryClient()
  // What is not sent yet survives switching threads and restarting, as in a running thread.
  const [draft, setDraft] = useJsonDraft(
    parkedDraftKey.text(task.id),
    host,
    '',
    (value): value is string => typeof value === 'string',
    (value) => !value.trim(),
  )
  const [files, setFiles] = useJsonDraft<Attachment[]>(
    parkedDraftKey.files(task.id),
    host,
    [],
    isAttachmentList,
    (value) => value.length === 0,
  )
  const drop = useChatDrop()
  const { name: hostName } = useHostConnection()
  const attachBlocked = parked.takesFiles
    ? undefined
    : t('Update Ramu on {0} to attach files to a waiting thread.', { '0': hostName })
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<{ text: string; files: Attachment[] } | null>(null)
  const startEditing = () => setEditing({ text: parked.prompt, files: parked.attachments ?? [] })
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
  const send = async (context: FileContext[], sent: Attachment[]) => {
    const text = draft.trim()
    let arrived = sent
    if (!text && !sent.length && !context.length) return
    const queued = await act(t('Queue message'), async () => {
      // An older host takes words alone, and would refuse the rest without saying why.
      if (attachBlocked && (sent.length || context.length)) throw new Error(attachBlocked)
      // It goes whole, once its files are on the host; they show how far they are in the box until then.
      arrived = await uploadsSettled(sent)
      return attachBlocked
        ? invoke('threads.queueParked', task.id, text)
        : invoke(
            'threads.queueParked',
            task.id,
            text,
            arrived.map((file) => file.id),
            context,
          )
    })
    if (!queued) return
    setDraft('')
    setFiles((current) => current.filter((file) => ![...sent, ...arrived].some((entry) => entry.id === file.id)))
  }
  const save = ({ text, files }: { text: string; files: Attachment[] }) =>
    void act(t('Edit message'), () =>
      invoke('threads.editParked', task.id, {
        prompt: text.trim(),
        ...(parked.takesFiles ? { attachments: files.map((file) => file.id) } : {}),
      }),
    ).then((saved) => saved && setEditing(null))
  // The picker shows the choice at once and stays usable while the host saves it; a refusal reads the start again.
  const changeSettings = async (settings: AgentSettings) => {
    const queryKey = ipcQueryKeyOn(host, 'threads.parked', task.id)
    // Not awaited, so the label changes in this same click.
    void client.cancelQueries({ queryKey }, { revert: false })
    client.setQueryData(queryKey, { ...parked, settings })
    try {
      client.setQueryData(queryKey, await invoke('threads.editParked', task.id, { settings }))
    } catch (error) {
      notifyError(errorText(error), t('Change model'))
      await client.invalidateQueries({ queryKey })
    }
  }
  const editor =
    editing === null ? undefined : (
      <MessageEditor
        value={editing}
        original={{ text: parked.prompt, files: parked.attachments ?? [] }}
        busy={busy}
        onChange={setEditing}
        onCancel={() => setEditing(null)}
        onSave={save}
      />
    )
  return (
    <div className="parked-thread relative flex min-h-0 flex-1 flex-col" data-parked="" {...drop.area}>
      {drop.dropping && <DropOverlay label={t('Drop to add to the message')} />}
      {/* The transcript's own edges and spacing, so nothing moves once the agent starts. */}
      <div className={`min-h-0 flex-1 overflow-auto ${TRANSCRIPT_VIEWPORT_CLASS}`}>
        <div
          className={`${TRANSCRIPT_COLUMN_CLASS} flex w-full flex-col gap-5 pt-[calc(var(--pane-bar-h,0px)+16px)] pb-[calc(var(--composer-inset,0px)+24px)]`}
        >
          <ParkedMessage
            text={parked.prompt}
            attachments={parked.attachments}
            from={parked.from}
            at={task.createdAt}
            taskId={task.id}
            editor={editor}
            onEdit={busy ? undefined : startEditing}
            status={
              <SendsWhenStarted
                task={task}
                parked={parked}
                own={messageSender(parked.from).kind === 'person'}
                busy={busy}
                onEdit={editing === null && messageSender(parked.from).kind !== 'person' ? startEditing : undefined}
              />
            }
          />
          {parked.messages.map((message, index) => {
            const from = message.origin ?? (message.from ? fromThread(message.from, message.text) : undefined)
            return (
              <div key={`${message.at}-${index}`} className="empty:hidden" data-parked-message="">
                <ParkedMessage
                  text={message.text}
                  attachments={message.attachments}
                  from={from}
                  at={message.at}
                  taskId={task.id}
                  status={
                    <QueuedLine
                      own={messageSender(from).kind === 'person'}
                      busy={busy}
                      onRemove={() => void act(t('Remove'), () => invoke('threads.unqueueParked', task.id, index))}
                    />
                  }
                />
              </div>
            )
          })}
        </div>
      </div>
      <div ref={composerInset} className={`${COMPOSER_OVER_CLASS} pb-4`}>
        <StartLimitNote settings={parked.settings} task={task} />
        <div className="mx-auto w-full max-w-[calc(var(--chat-column-width)-20px)] px-1.5 [&_.composer]:w-full">
          <ComposerStack>
            <UnstartedThreadStrip task={task} />
            <Composer
              scopeId={task.id}
              value={draft}
              onChange={setDraft}
              onSubmit={send}
              attachments={files}
              onAttachmentsChange={setFiles}
              attachmentsDraft={{ key: parkedDraftKey.files(task.id), host }}
              attachBlocked={attachBlocked}
              disabled={busy}
              goals={false}
              placeholder={t('Message this thread. It reads it after the first message when it starts.')}
              submitLabel="Queue message"
              controls={
                <AgentControls settings={parked.settings} onChange={changeSettings} disabled={busy} loginPending />
              }
            />
          </ComposerStack>
        </div>
      </div>
    </div>
  )
}

/** A queued message whose host named only the sending thread's title. */
const fromThread = (title: string, detail: string): MessageOrigin => ({ kind: 'thread-message', title, detail })

/**
 * One message the thread will read, drawn by the same rows the transcript uses once it is sent: the person's bubble, or
 * an incoming message for anyone else. Its `status` is part of it: inside the row, or right under the bubble.
 */
function ParkedMessage({
  text,
  attachments,
  from,
  at,
  taskId,
  editor,
  onEdit,
  status,
}: {
  text: string
  attachments?: Attachment[]
  from?: MessageOrigin
  at: number
  taskId: string
  editor?: ReactNode
  onEdit?: () => void
  status: ReactNode
}) {
  const sender = messageSender(from)
  // An incoming message's row has no place for files of its own, so they sit with its status.
  const incomingStatus = attachments?.length ? (
    <>
      <Attachments files={attachments} />
      {status}
    </>
  ) : (
    status
  )
  if (sender.kind !== 'person' && editor)
    return (
      <div className="flex flex-col gap-1.5">
        {editor}
        {status}
      </div>
    )
  if (from?.kind === 'ramu') return <RamuEventRow from={from} at={at} status={incomingStatus} />
  if (from && sender.kind !== 'person') return <ThreadMessageCard from={from} at={at} status={incomingStatus} />
  const via = sender.kind === 'person' ? sender.via : undefined
  return (
    <div className="flex flex-col gap-0.5">
      <UserMessage
        event={{
          kind: 'user',
          text: via && sender.kind === 'person' ? withChatAppQuote(from, sender.text ?? text, t) : text,
          at,
          attachments,
        }}
        via={via}
        taskId={taskId}
        latest
        editor={editor}
        onEdit={onEdit}
      />
      {status}
    </div>
  )
}

/**
 * One quiet line saying where a waiting message stands: under the person's bubble at the right, as the bubble is; in an
 * incoming message's row under its words, with the actions in line with the row's time.
 */
function MessageStatus({
  own,
  children,
  actions,
  ...data
}: {
  /** The message is the person's bubble. */
  own: boolean
  children: ReactNode
  actions?: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div
      className={cn(
        'flex min-h-6 min-w-0 items-center gap-1.5 text-caption text-muted-foreground',
        own && 'justify-end',
      )}
      role="status"
      {...data}
    >
      <Clock size={12} className="flex-none" aria-hidden="true" />
      <span className={cn('min-w-0 [overflow-wrap:anywhere]', !own && 'flex-1')}>{children}</span>
      {actions && <span className="flex flex-none items-center gap-1">{actions}</span>}
    </div>
  )
}

/**
 * Under the first message, quietly: it sends when the thread starts, and what that waits for (room on this host, or
 * the thread it starts after, a link that opens it). Edit is here too when the first message is not the person's
 * bubble, which has its own pencil; Cancel start ends a thread that waits on another, as Host notes does for room.
 */
function SendsWhenStarted({
  task,
  parked,
  own,
  busy,
  onEdit,
}: {
  task: Task
  parked: ParkedThread
  own: boolean
  busy: boolean
  /** Set when the first message is drawn as an incoming message, which has no pencil of its own. */
  onEdit?: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const { waiting } = parked
  const after = waiting.kind === 'thread' ? waiting : null
  const stopped = waiting.kind === 'stopped'
  const failure = waiting.kind === 'stopped' ? waiting.reason : undefined
  const unfinished = waiting.kind === 'stopped' ? waiting.after : undefined
  // What it waits for is said above the message box, where it can be started or opened.
  const said = !stopped && (!!roomAction(task) || !!task.waitsOn)
  const openable = !!after && ws.tasks.some((entry) => entry.id === after.taskId)
  return (
    <MessageStatus
      own={own}
      data-parked-status={waiting.kind}
      actions={
        (onEdit || after || stopped) && (
          <>
            {stopped && (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void invoke('threads.startNow', task.id).catch((error: unknown) =>
                    notifyError(errorText(error), t('Start now')),
                  )
                }
              >
                {t('Start now')}
              </Button>
            )}
            {(after || stopped) && (
              <Button
                size="xs"
                variant="ghost"
                className="font-normal text-muted-foreground"
                disabled={busy}
                title={t('Marks it done; Undo puts it back in its place.')}
                onClick={() =>
                  void invoke('tasks.done', task.id, true)
                    .then(() => offerThreadUndo('done', 1, () => invoke('tasks.done', task.id, false)))
                    .catch((error: unknown) => notifyError(errorText(error), t('Cancel start')))
                }
              >
                {t('Cancel start')}
              </Button>
            )}
            {onEdit && (
              <Button
                size="icon-xs"
                variant="ghost"
                className="text-muted-foreground"
                disabled={busy}
                aria-label={t('Change message')}
                title={t('Edit message')}
                onClick={onEdit}
              >
                <PenLine size={13} />
              </Button>
            )}
          </>
        )
      }
    >
      {stopped ? t('Stopped before it started') : t('Sends when it starts')}
      {!said && <span aria-hidden="true"> · </span>}
      {said ? null : after ? (
        <>
          {t('after')}{' '}
          {openable ? (
            <InlineAction tone="muted" title={t('Open thread')} onClick={() => ws.openTask(after.taskId)}>
              {after.title}
            </InlineAction>
          ) : (
            after.title
          )}
        </>
      ) : unfinished ? (
        t('“{0}” was marked done before it finished', { '0': unfinished.title })
      ) : failure ? (
        t('Could not start: {0}', { '0': failure })
      ) : stopped ? (
        t('not in the waiting line')
      ) : (
        t('waiting for room')
      )}
    </MessageStatus>
  )
}

/** Under a message queued after the first: it is queued, with a way to drop it. */
function QueuedLine({ own, busy, onRemove }: { own: boolean; busy: boolean; onRemove: () => void }) {
  useLanguage()
  return (
    <MessageStatus
      own={own}
      actions={
        <Button
          size="icon-xs"
          variant="ghost"
          className="text-muted-foreground"
          disabled={busy}
          aria-label={t('Drop this waiting message')}
          title={t('Remove')}
          onClick={onRemove}
        >
          <X size={12} />
        </Button>
      }
    >
      {t('Queued · sent after the first message')}
    </MessageStatus>
  )
}

/** The first message, changed in place: the words and files where the bubble was, then Cancel and Save. */
function MessageEditor({
  value,
  original,
  busy,
  onChange,
  onCancel,
  onSave,
}: {
  value: { text: string; files: Attachment[] }
  original: { text: string; files: Attachment[] }
  busy: boolean
  onChange: (value: { text: string; files: Attachment[] }) => void
  onCancel: () => void
  onSave: (value: { text: string; files: Attachment[] }) => void
}) {
  useLanguage()
  const changed = value.text.trim() !== original.text || value.files.length !== original.files.length
  const ready = !busy && changed && (!!value.text.trim() || value.files.length > 0)
  return (
    <div className="flex w-full min-w-[min(560px,100%)] flex-col gap-2" data-parked-editor="">
      {value.files.length > 0 && (
        <Attachments
          files={value.files}
          onRemove={(id) => onChange({ ...value, files: value.files.filter((file) => file.id !== id) })}
        />
      )}
      <Textarea
        autoFocus
        aria-label={t('Edit message')}
        className="max-h-[60vh] min-h-32"
        value={value.text}
        onChange={(event) => onChange({ ...value, text: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel()
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && ready) onSave(value)
        }}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={!ready} onClick={() => onSave(value)}>
          {t('Save')}
        </Button>
      </div>
    </div>
  )
}

/**
 * The model a waiting thread starts with is at a usage limit: says so, and what the thread does if it still is once
 * there is room, under the place in line, as the phone does.
 */
function StartLimitNote({ settings, task }: { settings: AgentSettings; task: Task }) {
  useLanguage()
  const selected = useUsage()
  const all = useAccountUsage()
  const { preferences } = useAppSettings()
  const { catalogs } = useModelSets()
  const { tasks } = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const peak = ownPeak(all.length ? all : selected, settings, preferences.providerBinaries, catalogs)
  if (peak?.status !== 'limited') return null
  const resets = peak.resetsAt
    ? new Date(peak.resetsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : null
  const noFallback = task.startLimit?.noFallback
  const [head, then] = limitedStartNote(peak, settings.autoFallback, windowLabel(peak).toLowerCase(), resets)
  return (
    <div
      className="mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-start gap-2 px-4 text-control text-need"
      role="status"
    >
      <Gauge size={14} className="mt-0.5 flex-none" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {t(head!.text, head!.values)}. {t(noFallback ? noFallbackText(noFallback) : then!.text)}
      </span>
      <LimitMoves moves={limitMoves([task], tasks)} />
      {!viewOnly && (
        <Button variant="ghost" size="xs" onClick={(event) => openNearbyModels(event.currentTarget)}>
          {t('Switch model…')}
        </Button>
      )}
      {noFallback && !viewOnly && <SetUpFallback />}
    </div>
  )
}
