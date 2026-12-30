import type { ReactNode } from 'react'
import { DragHandle } from '@/components/drag-handle'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { ComposerTraySection } from '../../../composer/ComposerTraySection'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CircleAlert, CornerDownRight, ListEnd, ListOrdered, Pause, Pencil, RotateCcw, Send, Trash2 } from '@/icons'
import type { QueuedMessage } from '@ramu/shared/types'
import {
  oneLine,
  queueHeader,
  queuedRowText,
  queuedWaitText,
  sendable,
  sendAllChoice,
  type SendAllKind,
} from '@ramu/shared/chat/queueActions'
import { parseTaskMessage } from '@ramu/shared/chat/agentTasks'
import { cn } from 'cn'
import { AttachmentGlimpse } from '../../../composer/Attachments'
import { useHost } from '../../../workspace/HostProvider'
import { useHeldOrder } from '../../../lib/heldOrder'
import { outbox, outboxNeedsPerson, type OutboxItem } from '../../../composer/outbox'
import { unsentDetail, unsentReason, visibleText } from '../lib/messages'
import { SendAllControl } from './SendAllButton'
import type { WaitingSend } from './PendingSubmission'
import { ICON_BUTTON_CLASS, QUEUED_MESSAGE_CLASS } from '../styles'

/** Runs an action and shows its failure above the message box. */
type Act = (fn: () => Promise<unknown>) => Promise<void>

/** One of a row's actions: its icon, with its name and what it does in the tooltip. */
function RowAction({
  label,
  tip = label,
  disabled,
  onClick,
  children,
}: {
  label: string
  tip?: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={ICON_BUTTON_CLASS}
      disabled={disabled}
      aria-label={label}
      title={tip}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/** Edit and Remove, each only where it can be done; `disabled` holds one back for a moment without moving the rest. */
function EditAndRemove({
  disabled,
  onEdit,
  onRemove,
}: {
  disabled?: boolean
  onEdit?: () => void
  onRemove?: () => void
}) {
  return (
    <>
      {onEdit && (
        <RowAction label={translate('Edit message')} disabled={disabled} onClick={onEdit}>
          <Pencil size={14} />
        </RowAction>
      )}
      {onRemove && (
        <RowAction
          label={translate('Drop this waiting message')}
          tip={translate('Remove')}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 size={14} />
        </RowAction>
      )}
    </>
  )
}

/** What a queued row says about when it goes, only where that differs from the header above it. */
export function queuedRowState(message: QueuedMessage, busyAgent: boolean): { label: string; tip?: string } | null {
  if (message.sending) return { label: translate('Sending…') }
  if (message.held) return { label: translate('Held while editing') }
  if (message.waits) {
    const { label, detail } = queuedWaitText(message.waits, translate)
    return { label, tip: detail }
  }
  if (message.joins && busyAgent) return { label: translate('Goes with the next message') }
  // An idle agent is left asleep for a little while, so reports finishing close together wake it once.
  if (message.joins && message.brief)
    return {
      label: translate('Goes with other reports'),
      tip: translate('Waits a little for the others, or goes with your next message'),
    }
  return null
}

/** A row's state after its words. A long one is cut before it takes the message's room. */
function RowState({ label, tip }: { label: string; tip?: string }) {
  return (
    <span className="queued-mode max-w-2/5 truncate" title={tip ?? label}>
      {label}
    </span>
  )
}

/** A message queued on the host for when the turn is done. It stays here until the agent takes it. */
function HostQueuedRow({
  message,
  sessionId,
  busyAgent,
  supportsSteering,
  configuring,
  readOnly,
  reorderDisabled,
  editing,
  leaving,
  act,
  onSend,
  onEdit,
  onRemoved,
}: {
  message: QueuedMessage
  sessionId: string
  busyAgent: boolean
  supportsSteering: boolean
  configuring: boolean
  /** This device may only read the host, so the row has no actions. */
  readOnly: boolean
  reorderDisabled: boolean
  /** This message is open in the message box, held on the host until it is saved or cancelled. */
  editing: boolean
  /** The host let it go and its message is on the way into the transcript: it can no longer be changed. */
  leaving: boolean
  act: Act
  /** Sends a queued message now or steers it; `interrupt` stops the running turn first. */
  onSend: (messageId: string, interrupt: boolean) => void
  onEdit: () => void
  onRemoved: () => void
}) {
  const { invoke } = useHost()
  const mode = editing ? null : queuedRowState(message, busyAgent)
  const locked = configuring || leaving || !!message.sending
  const relay = parseTaskMessage(message.text)
  const { sender, text } = relay
    ? { sender: `To ${relay.name}`, text: relay.body }
    : message.from
      ? queuedRowText(message, translate)
      : { text: visibleText(message.text) || (message.attachments ?? []).map((file) => file.name).join(', ') }
  // Two ways not to wait for the turn to end: Steer joins it once the active tools finish; Send now waits for nothing.
  // Where the agent takes input mid-turn it gets the message at once, elsewhere the host stops the turn first.
  const steer = () => onSend(message.id, false)
  const sendNow = () => onSend(message.id, true)
  const canSend = !message.sending && !editing && !message.held && sendable(message)
  const sendTip = message.waits
    ? queuedWaitText(message.waits, translate).detail
    : !busyAgent
      ? translate('Send now')
      : supportsSteering
        ? translate('Send it now, without waiting for the running tool')
        : translate('Stop the turn and send it now')
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: message.id,
    disabled: locked || readOnly || reorderDisabled || editing,
  })
  return (
    <div
      ref={setNodeRef}
      className={message.waits ? `${QUEUED_MESSAGE_CLASS} flex-wrap` : QUEUED_MESSAGE_CLASS}
      aria-current={editing || undefined}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : undefined,
        position: 'relative',
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      {reorderDisabled ? null : (
        <DragHandle
          ref={setActivatorNodeRef}
          aria-label={translate('Drag to reorder')}
          title={translate('Drag to reorder')}
          disabled={locked}
          {...attributes}
          {...listeners}
        />
      )}
      <span className={cn('queued-text', reorderDisabled && 'pl-0.5')} title={sender ? `${sender}: ${text}` : text}>
        {editing ? <span className="text-primary">{translate('Open in the message box')} · </span> : null}
        {sender ? <span className="queued-sender text-muted-foreground">{oneLine(sender)}: </span> : null}
        {oneLine(text)}
      </span>
      {message.attachments?.length ? <AttachmentGlimpse files={message.attachments} /> : null}
      {mode && <RowState {...mode} />}
      {!readOnly && (
        <div className="flex flex-none items-center gap-1">
          {busyAgent && supportsSteering && canSend && (
            <RowAction
              label={translate('Steer')}
              tip={`${translate('Steer')}: ${translate('Send after active tools finish')}`}
              disabled={locked}
              onClick={steer}
            >
              <CornerDownRight size={14} />
            </RowAction>
          )}
          {canSend && (
            <RowAction label={translate('Send now')} tip={sendTip} disabled={locked} onClick={sendNow}>
              <Send size={14} />
            </RowAction>
          )}
          <EditAndRemove
            disabled={locked}
            // Another sender's message is worded for the agent, so it is not opened in the message box.
            {...(message.sending || editing || relay || message.from ? {} : { onEdit })}
            {...(message.sending
              ? {}
              : {
                  onRemove: () => {
                    onRemoved()
                    void act(() => invoke('agent.removeQueued', sessionId, message.id))
                  },
                })}
          />
        </div>
      )}
      {/* Its own line, so what to do is read without hovering, however narrow the tray is. */}
      {message.waits && !editing && (
        <span
          className={cn('basis-full pb-1 text-caption text-muted-foreground', reorderDisabled ? 'pl-0.5' : 'pl-6.5')}
        >
          {queuedWaitText(message.waits, translate).detail}
        </span>
      )}
    </div>
  )
}

/** A row's lead mark, in the room a drag handle takes. */
function Lead({ children }: { children?: ReactNode }) {
  return <span className="flex w-[18px] flex-none items-center justify-center">{children}</span>
}

/** What is true of every waiting message, once above them all, with what sends or resumes them. */
function QueueHead({
  label,
  hint,
  paused,
  onResume,
  children,
}: {
  label: string
  hint?: string
  paused: boolean
  onResume?: () => void
  children?: ReactNode
}) {
  return (
    <div className="queued-head flex min-h-(--action-size) items-center gap-2 text-control text-muted-foreground">
      <Lead>{paused ? <Pause size={14} aria-hidden="true" /> : <ListEnd size={14} aria-hidden="true" />}</Lead>
      <span className="min-w-0 truncate" title={hint}>
        {label}
      </span>
      {onResume && (
        <Button
          variant="ghost"
          size="sm"
          className="font-normal"
          title={translate('Resume messages')}
          onClick={onResume}
        >
          {translate('Resume')}
        </Button>
      )}
      <div className="ml-auto flex-none">{children}</div>
    </div>
  )
}

/** A message waiting on this device for the host to come back, after everything the host already queued. The host can't send it early. */
function OutboxRow({
  item,
  waiting,
  hostName,
  hostOffline,
  readOnly,
  besideQueued,
  besideHandles,
  editing,
  onEdit,
}: {
  item: OutboxItem
  /** Its files, or those of a message before it, are on their way to the host. */
  waiting: WaitingSend | null
  hostName: string
  hostOffline: boolean
  readOnly: boolean
  /** Messages queued on the host are above, so the header speaks for those and this row says when it goes. */
  besideQueued: boolean
  /** The rows above have drag handles, whose room this row keeps so the words line up. */
  besideHandles: boolean
  /** This message is open in the message box, held on this device until it is saved or cancelled. */
  editing: boolean
  onEdit: () => void
}) {
  const host = useHost().id
  const full = visibleText(item.text) || item.attachments.map((file) => file.name).join(', ')
  const sending = item.state === 'sending',
    failed = outboxNeedsPerson(item),
    // Lost on the way and sent again by itself: still going out, though it can be changed or retried meanwhile.
    again = item.state === 'failed' && !failed
  const status = sending
    ? (waiting?.note ?? translate('Sending…'))
    : failed
      ? [unsentReason(item.error), unsentDetail(item.error)].filter(Boolean).join('\n')
      : again && !hostOffline
        ? translate('Trying again')
        : translate('Sends when {0} is back', { 0: hostName })
  return (
    <div className={QUEUED_MESSAGE_CLASS} aria-current={editing || undefined}>
      {sending || again ? (
        <Lead>
          <Send size={14} className="text-(--run)" aria-hidden="true" />
        </Lead>
      ) : failed ? (
        <Lead>
          <CircleAlert size={14} className="text-bad" aria-hidden="true" />
        </Lead>
      ) : (
        besideHandles && <Lead />
      )}
      <span
        className={cn('queued-text', !sending && !again && !failed && !besideHandles && 'pl-0.5')}
        title={failed ? `${full}\n\n${status}` : full}
      >
        {editing ? <span className="text-primary">{translate('Open in the message box')} · </span> : null}
        {oneLine(full)}
        {failed && <span className="sr-only">{status}</span>}
      </span>
      {item.attachments.length ? <AttachmentGlimpse files={item.attachments} /> : null}
      {(sending || again || (!failed && besideQueued)) && !editing && <RowState label={status} />}
      <div className="flex flex-none items-center gap-1">
        {(failed || again) && !hostOffline && !readOnly && !editing && (
          <RowAction label={translate('Retry')} onClick={() => outbox(host).retry(item.id)}>
            <RotateCcw size={14} />
          </RowAction>
        )}
        {(!sending || waiting) && (
          <EditAndRemove
            {...(editing || readOnly || (sending && !waiting?.onEdit) ? {} : { onEdit: waiting?.onEdit ?? onEdit })}
            {...(sending && !waiting?.onCancel
              ? {}
              : { onRemove: waiting?.onCancel ?? (() => outbox(host).remove(item.id)) })}
          />
        )}
      </div>
    </div>
  )
}

/**
 * The messages waiting to be sent: those the host queued, then those held on this device while the host is
 * unreachable. Editing opens a message in the message box; it stays held in its place, on the host or on this device,
 * until it is saved there.
 */
export function QueuedMessages({
  sessionId,
  queued: saved,
  leaving = new Set(),
  onRemoved,
  pending,
  hostName,
  hostOffline,
  busyAgent,
  paused = false,
  stopped = false,
  steers,
  supportsSteering,
  configuring,
  readOnly = false,
  act,
  onSend,
  onSendAll,
  editingId,
  onEdit,
  onEditPending,
  waitingRow,
}: {
  sessionId: string
  /** The host's queue, with any row it just let go of still drawn until its message is in the transcript. */
  queued: QueuedMessage[]
  /** Rows the host let go of, drawn until their message is in the transcript. */
  leaving?: ReadonlySet<string>
  /** The person removed a row: it leaves at once. */
  onRemoved: (messageId: string) => void
  /** `submission` is the send it stands for, when that goes under another id. */
  pending: (OutboxItem & { submission?: string })[]
  hostName: string
  hostOffline: boolean
  busyAgent: boolean
  /** The queue waits for the person to resume it. */
  paused?: boolean
  /** The person's Stop is what paused it. */
  stopped?: boolean
  /** Whether the agent takes messages mid-turn, as its host says; an older host does not. */
  steers?: boolean
  supportsSteering: boolean
  configuring: boolean
  readOnly?: boolean
  act: Act
  /** Sends a queued message now or steers it; `interrupt` stops the running turn first. */
  onSend: (messageId: string, interrupt: boolean) => void
  /** Sends or steers every message waiting in this conversation; left out with fewer than two. */
  onSendAll?: (kind: SendAllKind) => void
  /** The queued or waiting message open in the message box, if any. */
  editingId: string | null
  /** Opens a queued message in the message box to change it. */
  onEdit: (message: QueuedMessage) => void
  /** Opens a message waiting on this device in the message box to change it. */
  onEditPending: (item: OutboxItem) => void
  /** What a message waiting for its files says and offers; null for any other. */
  waitingRow: (id: string) => WaitingSend | null
}) {
  useLanguage()
  const { invoke } = useHost()
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  // The dropped order shows at once and stays until the host's queue matches it.
  const ordered = useHeldOrder(saved)
  const queued = ordered.items
  const ids = queued.filter((message) => !leaving.has(message.id)).map((message) => message.id)
  const reorder = (event: DragEndEvent) => {
    const from = ids.indexOf(String(event.active.id)),
      to = event.over ? ids.indexOf(String(event.over.id)) : -1
    if (readOnly || configuring || from < 0 || to < 0 || from === to) return
    const next = arrayMove(ids, from, to)
    ordered.hold(next)
    void act(() =>
      Promise.resolve(invoke('agent.reorderQueued', sessionId, next)).catch((error: unknown) => {
        ordered.release()
        throw error
      }),
    )
  }
  const onHost = queued.length > 0
  const handles = !readOnly && queued.length > 1
  // Only messages kept on this device: they wait for the host rather than for a turn.
  const head: ReturnType<typeof queueHeader> = onHost
    ? queueHeader({ running: busyAgent, paused, stopped })
    : { label: 'Sends when {0} is back' }
  return (
    <ComposerTraySection
      className="message-queue"
      aria-label={translate('Queued messages')}
      defaultOpen
      title={translate('Queued')}
      count={queued.length + pending.length}
      icon={<ListOrdered />}
    >
      <div className="message-queue-list @container">
        <QueueHead
          label={translate(head.label, { 0: hostName })}
          {...(head.hint ? { hint: translate(head.hint) } : {})}
          paused={onHost && paused}
          {...(onHost && paused && !readOnly && !hostOffline
            ? { onResume: () => void act(() => Promise.resolve(invoke('agent.resumeQueue', sessionId))) }
            : {})}
        >
          {onSendAll && !readOnly && (
            <SendAllControl
              choice={sendAllChoice({ running: busyAgent, paused, steers })}
              disabled={configuring || hostOffline}
              onSend={onSendAll}
            />
          )}
        </QueueHead>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {queued.map((message) => (
              <HostQueuedRow
                key={message.id}
                message={message}
                sessionId={sessionId}
                busyAgent={busyAgent}
                supportsSteering={supportsSteering}
                configuring={configuring}
                readOnly={readOnly}
                reorderDisabled={!handles}
                editing={editingId === message.id}
                leaving={leaving.has(message.id)}
                act={act}
                onSend={onSend}
                onEdit={() => onEdit(message)}
                onRemoved={() => onRemoved(message.id)}
              />
            ))}
          </SortableContext>
        </DndContext>
        {/* Outbox messages wait on this device, after everything the host already queued. Same row, but the host can't send them early. */}
        {pending.map((item) => (
          <OutboxRow
            key={item.id}
            item={item}
            waiting={waitingRow(item.id)}
            hostName={hostName}
            hostOffline={hostOffline}
            readOnly={readOnly}
            besideQueued={onHost}
            besideHandles={handles}
            editing={editingId !== null && (editingId === item.id || editingId === item.submission)}
            onEdit={() => onEditPending(item)}
          />
        ))}
      </div>
    </ComposerTraySection>
  )
}
