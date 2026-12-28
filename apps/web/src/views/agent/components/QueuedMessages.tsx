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
import { CircleAlert, CornerDownRight, ListEnd, ListOrdered, Pencil, RotateCcw, Send, Trash2 } from '@/icons'
import type { QueuedMessage } from '@ramu/shared/types'
import {
  oneLine,
  queuedText,
  queuedWaitText,
  sendable,
  sendAllChoice,
  type SendAllKind,
} from '@ramu/shared/chat/queueActions'
import { parseTaskMessage } from '@ramu/shared/chat/agentTasks'
import { AttachmentGlimpse } from '../../../composer/Attachments'
import { useHost } from '../../../workspace/HostProvider'
import { useHeldOrder } from '../../../lib/heldOrder'
import { outbox, type OutboxItem } from '../../../composer/outbox'
import { unsentDetail, unsentReason, visibleText } from '../lib/messages'
import { SendAllControl } from './SendAllButton'
import type { WaitingSend } from './PendingSubmission'
import { ICON_BUTTON_CLASS, QUEUED_MESSAGE_CLASS } from '../styles'

/** Runs an action and shows its failure above the message box. */
type Act = (fn: () => Promise<unknown>) => Promise<void>

/**
 * Remove, "Edit message" and, while a turn runs, "Send now" for a queued row: the message goes into the running turn at
 * once, without waiting for the running tools, as Claude Code's own send now does.
 */
function QueuedRowActions({
  removeDisabled,
  onRemove,
  editDisabled,
  onEdit,
}: {
  removeDisabled?: boolean
  onRemove: () => void
  editDisabled?: boolean
  onEdit: () => void
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        disabled={editDisabled}
        aria-label={translate('Edit message')}
        title={translate('Edit message')}
        onClick={onEdit}
      >
        <Pencil size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        disabled={removeDisabled}
        aria-label={translate('Drop this waiting message')}
        title={translate('Remove')}
        onClick={onRemove}
      >
        <Trash2 size={14} />
      </Button>
    </>
  )
}

/**
 * What a queued row says about when it goes: when the turn ends. While it is being sent or held for an edit, that
 * instead.
 */
export function queuedModeLabel(message: QueuedMessage, busyAgent: boolean): { label: string; tip?: string } {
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
  return { label: translate('Send when done'), ...(busyAgent ? { tip: translate('Sends when this turn ends') } : {}) }
}

/** A message queued on the host for when the turn is done. It stays here until the agent takes it. */
function HostQueuedRow({
  message,
  sessionId,
  busyAgent,
  supportsSteering,
  configuring,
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
  const mode = queuedModeLabel(message, busyAgent)
  const locked = configuring || leaving || !!message.sending
  const relay = parseTaskMessage(message.text)
  const full = relay
    ? `To ${relay.name}: ${relay.body}`
    : message.from
      ? queuedText(message, translate)
      : visibleText(message.text) || (message.attachments ?? []).map((file) => file.name).join(', ')
  // Two ways not to wait for the turn to end: Steer joins it once the active tools finish; Send now waits for nothing.
  // Where the agent takes input mid-turn it gets the message at once, elsewhere the host stops the turn first.
  const steer = () => onSend(message.id, false)
  const sendNow = () => onSend(message.id, true)
  const unsendable = locked || editing || !!message.held || !sendable(message)
  const steerTip = supportsSteering
    ? translate('Send after active tools finish')
    : translate("This provider can't steer a running turn")
  const sendTip = message.waits
    ? queuedWaitText(message.waits, translate).detail
    : !busyAgent
      ? translate('Send now')
      : supportsSteering
        ? translate('Send it now, without waiting for the running tool')
        : translate('Stop the turn and send it now')
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: message.id,
    disabled: locked || reorderDisabled || editing,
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
      <ListEnd size={15} className="queued-icon flex-none text-muted-foreground" aria-hidden="true" />
      <span className="queued-text" title={full}>
        {editing ? <span className="text-primary">{translate('Open in the message box')} · </span> : null}
        {oneLine(full)}
      </span>
      {message.attachments?.length ? <AttachmentGlimpse files={message.attachments} /> : null}
      <div className="ml-auto flex flex-none items-center gap-1">
        {/* A narrow tray drops the usual state and the button words before it cuts the message to nothing. */}
        <span className="queued-mode @max-[36rem]:hidden" title={mode.tip}>
          {mode.label}
        </span>
        {busyAgent && (
          <div className="inline-flex flex-none" title={steerTip}>
            <Button
              variant="ghost"
              size="sm"
              className="queued-steer text-muted-foreground disabled:pointer-events-none"
              disabled={unsendable || !supportsSteering}
              onClick={steer}
            >
              <CornerDownRight size={14} />
              <span className="@max-[28rem]:sr-only">{translate('Steer')}</span>
            </Button>
          </div>
        )}
        <div className="inline-flex flex-none" title={sendTip}>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground disabled:pointer-events-none"
            disabled={unsendable}
            onClick={sendNow}
          >
            <Send size={14} />
            <span className="@max-[28rem]:sr-only">{translate('Send now')}</span>
          </Button>
        </div>
        <QueuedRowActions
          removeDisabled={locked}
          // Another sender's message is worded for the agent, so it is not opened in the message box.
          editDisabled={locked || editing || !!relay || !!message.from}
          onRemove={() => {
            onRemoved()
            void act(() => invoke('agent.removeQueued', sessionId, message.id))
          }}
          onEdit={onEdit}
        />
      </div>
      {/* Its own line, so what to do is read without hovering, however narrow the tray is. */}
      {message.waits && !editing && (
        <span className="text-muted-foreground text-caption basis-full pl-6 pb-1">
          {queuedWaitText(message.waits, translate).detail}
        </span>
      )}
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
  editing,
  onEdit,
}: {
  item: OutboxItem
  /** Its files, or those of a message before it, are on their way to the host. */
  waiting: WaitingSend | null
  hostName: string
  hostOffline: boolean
  readOnly: boolean
  /** This message is open in the message box, held on this device until it is saved or cancelled. */
  editing: boolean
  onEdit: () => void
}) {
  const host = useHost().id
  const full = visibleText(item.text) || item.attachments.map((file) => file.name).join(', ')
  const sending = item.state === 'sending',
    failed = item.state === 'failed'
  const status = sending
    ? (waiting?.note ?? translate('Sending…'))
    : failed
      ? [unsentReason(item.error), unsentDetail(item.error)].filter(Boolean).join('\n')
      : translate('Sends when {0} is back', { 0: hostName })
  return (
    <div className={QUEUED_MESSAGE_CLASS} aria-current={editing || undefined}>
      {sending ? (
        <Send size={15} className="queued-icon flex-none text-(--run)" aria-hidden="true" />
      ) : failed ? (
        <CircleAlert size={15} className="queued-icon flex-none text-bad" aria-hidden="true" />
      ) : (
        <ListEnd size={15} className="queued-icon flex-none text-muted-foreground" aria-hidden="true" />
      )}
      <span className="queued-text" title={`${full}\n\n${status}`}>
        {editing ? <span className="text-primary">{translate('Open in the message box')} · </span> : null}
        {oneLine(full)}
        {!sending && <span className="sr-only">{status}</span>}
      </span>
      {item.attachments.length ? <AttachmentGlimpse files={item.attachments} /> : null}
      {sending && <span className="queued-mode">{status}</span>}
      {failed && (
        <div className="inline-flex flex-none" title={hostOffline ? status : translate('Retry')}>
          <Button
            variant="ghost"
            size="icon-xs"
            className={`${ICON_BUTTON_CLASS} queued-steer gap-[5px] text-muted-foreground disabled:pointer-events-none`}
            aria-label={translate('Retry')}
            disabled={hostOffline || readOnly || editing}
            onClick={() => outbox(host).retry(item.id)}
          >
            <RotateCcw size={14} />
          </Button>
        </div>
      )}
      <QueuedRowActions
        removeDisabled={sending && !waiting?.onCancel}
        onRemove={waiting?.onCancel ?? (() => outbox(host).remove(item.id))}
        editDisabled={(sending && !waiting?.onEdit) || editing || readOnly}
        onEdit={waiting?.onEdit ?? onEdit}
      />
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
        {onSendAll && !readOnly && (
          <SendAllControl
            choice={sendAllChoice({ running: busyAgent, paused, steers })}
            disabled={configuring || hostOffline}
            onSend={onSendAll}
          />
        )}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {queued.map((message) => (
              <HostQueuedRow
                key={message.id}
                message={message}
                sessionId={sessionId}
                busyAgent={busyAgent}
                supportsSteering={supportsSteering}
                configuring={configuring || readOnly}
                reorderDisabled={readOnly || queued.length < 2}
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
            editing={editingId !== null && (editingId === item.id || editingId === item.submission)}
            onEdit={() => onEditPending(item)}
          />
        ))}
      </div>
    </ComposerTraySection>
  )
}
