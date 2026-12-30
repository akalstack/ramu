import { useEffect, useRef } from 'react'
import { nextToSend } from '@ramu/shared/outbox'
import { Clock, MoreHorizontal, RotateCcw } from '@/icons'
import { AUTO_PROJECT } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { LocalInlineAction } from '@/components/inline-action'
import { Row } from '@/components/list-row'
import { RowButton } from '@/components/row-button'
import { sendMarkDelay } from '@ramu/shared/chat/waitingSend'
import { useDelayedStatus } from '../lib/useDelayedStatus'
import { StatusGlyph } from '@/components/status-glyph'
import { Message, MessageContent } from '@/components/ui/message'
import { UserBubble } from '../chat/UserBubble'
import { notify, type AppToastData } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { outbox } from './outbox'
import { deliverPendingThread, pendingThreads, usePendingThreads, type PendingThread } from './pendingThreads'
import { sendingThreads, useSendOnScreen, type SendingThread } from '../workspace/startingThreads'

/**
 * Delivers what this device holds for each host once it is connected. Threads waiting for a host start one at a time,
 * oldest first, each said so with a way to open it; one that failed waits for Retry without holding back the next. A
 * host that drops mid-send leaves the thread waiting rather than failed. Each host's message outbox is woken here
 * too, so messages written before a restart go out without their thread being opened.
 */
export function PendingThreadDelivery() {
  useLanguage()
  const computers = useComputers()
  const waiting = usePendingThreads()
  const { select } = useHostSelection()
  // A failure is judged against the connection as it is when the call ends, not when it began.
  const latestComputers = useRef(computers)
  latestComputers.current = computers
  useEffect(() => {
    for (const computer of computers?.computers ?? []) outbox(computer.id)
  }, [computers])
  useEffect(() => {
    for (const host of computers?.computers ?? []) {
      if (host.status !== 'connected') continue
      const item = nextToSend(
        waiting,
        (entry) => entry.hostId === host.id,
        (entry) => entry.state === 'failed',
      )
      if (!item) continue
      pendingThreads().update(item.id, { state: 'sending', error: undefined })
      void deliverPendingThread(item, (method, ...args) =>
        (invokeOn as unknown as (host: string, method: string, ...args: unknown[]) => Promise<unknown>)(
          item.hostId,
          method,
          ...args,
        ),
      )
        .then(({ taskId, sessionId }) => {
          pendingThreads().remove(item.id)
          const open = () => select(item.hostId, { kind: 'task', taskId, sessionId })
          notify.add<AppToastData>({
            id: `pending-thread:${item.id}`,
            type: 'success',
            title: t('Started “{0}”', { '0': item.title }),
            description: host.name,
            timeout: TOAST_MS.success,
            data: { open },
            actionProps: { children: t('Open'), onClick: open },
          })
        })
        .catch((error) => {
          const now = latestComputers.current?.computers.find((computer) => computer.id === item.hostId)
          pendingThreads().update(
            item.id,
            now?.status === 'connected' ? { state: 'failed', error: errorText(error) } : { state: 'waiting' },
          )
        })
    }
  }, [waiting, computers, select])
  return null
}

/**
 * What a waiting thread says about itself: starting, why it failed, or which host it waits for. One whose host is only
 * reconnecting reads as starting until that has lasted, as a message on its way does.
 */
function usePendingState(item: PendingThread, hostName: string): { starting: boolean; text: string } {
  const hostStatus = useComputers()?.computers.find((computer) => computer.id === item.hostId)?.status
  const waits = useDelayedStatus(
    item.id,
    item.state === 'waiting' ? 'waiting' : null,
    sendMarkDelay({ attention: false, since: item.createdAt }, hostStatus, Date.now()),
  )
  if (item.state === 'failed')
    // Kept as written when it happened, so it is put into the person's language where it is shown.
    return { starting: false, text: item.error ? t(item.error) : t('Could not start') }
  const starting = item.state === 'sending' || !waits
  return { starting, text: starting ? t('Starting…') : t('Starts when {0} is back', { '0': hostName }) }
}

type Select = ReturnType<typeof useHostSelection>['select']

/** Opens the start page a send went out from, showing it: as it starts, or with its message back in the box. */
function openSend(select: Select, { id, hostId, page, taskId, done }: SendingThread) {
  if (done && taskId) return select(hostId, { kind: 'task', taskId })
  sendingThreads.comeBack(id)
  select(hostId, { kind: 'new', projectId: page })
}

/** Says that a start failed after the person had left its page, with the way back to the message. */
export function noteStartFailed(select: Select, id: string, reason: string) {
  const send = sendingThreads.get(id)
  if (!send) return
  const open = () => {
    const now = sendingThreads.get(id)
    if (now) openSend(select, now)
  }
  notify.add<AppToastData>({
    id: `start:${id}`,
    type: 'error',
    title: t('Could not start “{0}”', { 0: send.title }),
    description: reason,
    timeout: TOAST_MS.error,
    data: { open },
    actionProps: { children: t('Show message'), onClick: open },
  })
}

/**
 * What was sent from New thread or New project and its host is still making, at the top of the list it will stand in:
 * there from the moment it is sent, selected while its page is in front, and opening that page. One that failed after the person left
 * keeps its message until they come back for it.
 */
export function SendingRows({ sends, namesHost }: { sends: readonly SendingThread[]; namesHost: boolean }) {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const onScreen = useSendOnScreen()
  const { select } = useHostSelection()
  return sends.map((send) => {
    const host = namesHost && computers.find((computer) => computer.id === send.hostId)?.name
    const state = send.returned ? (send.returned.reason ?? t('Could not start')) : send.status
    return (
      <Row
        key={send.id}
        height="nav"
        lines={2}
        lead={<StatusGlyph status={send.returned ? 'failed' : 'running'} size={14} label={null} />}
        title={send.title}
        reason={host ? `${host} · ${state}` : state}
        tooltip={send.returned ? state : undefined}
        selected={send.id === onScreen}
        aria-current={send.id === onScreen || undefined}
        onClick={() => openSend(select, send)}
      />
    )
  })
}

/**
 * The threads started here while this host was away, at the top of its thread list: what each says, that it waits
 * for the host, and Retry, Move to another connected host or Remove. A row opens New thread on its project, where its
 * first message shows and can be edited.
 */
export function PendingThreadsSection({ hostId }: { hostId: string }) {
  useLanguage()
  const items = usePendingThreads(hostId)
  const computers = useComputers()
  const { select } = useHostSelection()
  if (!items.length) return null
  const others = (computers?.computers ?? []).filter(
    (computer) => computer.id !== hostId && computer.status === 'connected',
  )
  const hostName = computers?.computers.find((computer) => computer.id === hostId)?.name ?? ''
  return (
    <div className="flex flex-col gap-0.5 pb-2" aria-label={t('Waiting for host')}>
      {items.map((item) => (
        <PendingRow
          key={item.id}
          item={item}
          hostName={hostName}
          others={others}
          onOpen={() => select(hostId, { kind: 'new', projectId: item.projectId ?? AUTO_PROJECT })}
        />
      ))}
    </div>
  )
}

function PendingRow({
  item,
  hostName,
  others,
  onOpen,
}: {
  item: PendingThread
  hostName: string
  others: { id: string; name: string }[]
  onOpen: () => void
}) {
  const failed = item.state === 'failed'
  const { starting, text } = usePendingState(item, hostName)
  return (
    <div className="group row-fill flex min-w-0 items-center gap-0.5 rounded-(--radius-s)">
      <RowButton size="sm" onClick={onOpen} title={item.prompt} className="row-main flex-1">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-foreground">{item.title}</span>
          <span className={`truncate text-caption ${failed ? 'text-bad' : 'text-muted-foreground'}`}>{text}</span>
        </span>
        {starting ? (
          <StatusGlyph status="running" size={14} label={null} />
        ) : (
          <Clock size={14} className={`flex-none ${failed ? 'text-bad' : 'text-muted-foreground'}`} />
        )}
      </RowButton>
      {failed && <RetryButton id={item.id} />}
      <Menu
        label={t('Thread options')}
        icon={<MoreHorizontal size={14} />}
        align="end"
        disabled={item.state === 'sending'}
        items={[
          ...others.map((computer) => ({
            key: `move:${computer.id}`,
            pick: true,
            label: t('Start on {0} instead', { '0': computer.name }),
            onSelect: () => pendingThreads().move(item.id, computer.id),
          })),
          { key: 'remove', label: t('Remove'), onSelect: () => pendingThreads().remove(item.id) },
        ]}
      />
    </div>
  )
}

/** A waiting first message's line: the project it starts in, then how it stands. */
function PendingLine({ item, hostName, project }: { item: PendingThread; hostName: string; project: string }) {
  const { starting, text } = usePendingState(item, hostName)
  return (
    <>
      {starting ? (
        <StatusGlyph status="running" size={12} label={null} />
      ) : (
        <Clock size={12} className="flex-none" aria-hidden="true" />
      )}
      <span>
        {t('New thread · {0}', { '0': project })} · {text}
      </span>
    </>
  )
}

function RetryButton({ id }: { id: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={t('Retry')}
      onClick={() => pendingThreads().update(id, { state: 'waiting', error: undefined })}
    >
      <RotateCcw size={13} />
    </Button>
  )
}

/**
 * New thread's view of the threads waiting for this host: each first message as it will open the thread, with what
 * it waits for and Edit (back into the message box), Remove and, after a failure, Retry.
 */
export function QueuedThreads({
  hostId,
  hostName,
  projectName,
  onEdit,
}: {
  hostId: string
  hostName: string
  /** The project a waiting thread will start in; null when it is chosen once the host is back. */
  projectName: (projectId: string | null) => string
  onEdit: (item: PendingThread) => void
}) {
  useLanguage()
  const items = usePendingThreads(hostId)
  if (!items.length) return null
  return (
    <section className="flex flex-col gap-3 px-1 pb-1" aria-label={t('Waiting for host')}>
      {items.map((item) => {
        const failed = item.state === 'failed'
        const sending = item.state === 'sending'
        return (
          <Message key={item.id} align="end" aria-busy={sending}>
            <MessageContent className="max-w-[78%] items-end gap-1">
              <div className={sending ? undefined : 'opacity-70'}>
                <UserBubble>
                  <span className="line-clamp-6 whitespace-pre-wrap break-words">{item.prompt || item.title}</span>
                </UserBubble>
              </div>
              <div
                role="status"
                className={`flex flex-wrap items-center justify-end gap-x-1.5 text-caption ${failed ? 'text-bad' : 'text-muted-foreground'}`}
              >
                <PendingLine item={item} hostName={hostName} project={projectName(item.projectId)} />
                {!sending && (
                  <>
                    {failed && (
                      <LocalInlineAction
                        onClick={() => pendingThreads().update(item.id, { state: 'waiting', error: undefined })}
                      >
                        {t('Retry')}
                      </LocalInlineAction>
                    )}
                    <LocalInlineAction
                      onClick={() => {
                        const taken = pendingThreads().take(item.id)
                        if (taken) onEdit(taken)
                      }}
                    >
                      {t('Edit')}
                    </LocalInlineAction>
                    <LocalInlineAction tone="muted" onClick={() => pendingThreads().remove(item.id)}>
                      {t('Remove')}
                    </LocalInlineAction>
                  </>
                )}
              </div>
            </MessageContent>
          </Message>
        )
      })}
    </section>
  )
}
