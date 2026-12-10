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
import {
  CircleAlert,
  CornerDownRight,
  ListEnd,
  ListOrdered,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
} from '@/icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { queuedText } from '@ramu/shared/chat/queueActions'
import { parseTaskMessage } from '@ramu/shared/chat/agentTasks'
import { Attachments } from '../../../composer/Attachments'
import { Menu } from '../../../Menu'
import { useHost } from '../../../workspace/HostProvider'
import { useHeldOrder } from '../../../lib/heldOrder'
import { outbox, type OutboxItem } from '../../../composer/outbox'
import { unsentDetail, unsentReason, visibleText } from '../lib/messages'
import { ICON_BUTTON_CLASS, QUEUED_MESSAGE_CLASS, GHOST_TEXT_BUTTON_CLASS } from '../styles'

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
  onSendNow,
}: {
  removeDisabled: boolean
  onRemove: () => void
  editDisabled?: boolean
  onEdit: () => void
  onSendNow?: () => void
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        disabled={removeDisabled}
        aria-label={translate('Remove queued message')}
        title={translate('Remove')}
        onClick={onRemove}
      >
        <Trash2 size={14} />
      </Button>
      <Menu
        label={translate('Queued message actions')}
        icon={<MoreHorizontal size={14} />}
        className={ICON_BUTTON_CLASS}
        align="end"
        items={[
          ...(onSendNow
            ? [
                {
                  key: 'send-now',
                  label: (
                    <>
                      <Send size={14} /> {translate('Send now')}
                    </>
                  ),
                  ...(editDisabled === undefined ? {} : { disabled: editDisabled }),
                  onSelect: onSendNow,
                },
              ]
            : []),
          {
            key: 'edit',
            label: (
              <>
                <Pencil size={14} /> {translate(' Edit message')}
              </>
            ),
            ...(editDisabled === undefined ? {} : { disabled: editDisabled }),
            onSelect: onEdit,
          },
        ]}
      />
    </>
  )
}

/** A message the host has queued for the next turn. Steers wait in the transcript instead. */
function HostQueuedRow({
  message,
  sessionId,
  busyAgent,
  supportsSteering,
  configuring,
  reorderDisabled,
  editing,
  act,
  onSend,
  onEdit,
}: {
  message: QueuedMessage
  sessionId: string
  busyAgent: boolean
  supportsSteering: boolean
  configuring: boolean
  reorderDisabled: boolean
  /** This message is open in the message box, held on the host until it is saved or cancelled. */
  editing: boolean
  act: Act
  /** Sends a queued message now or steers it; `interrupt` stops the running turn first. */
  onSend: (messageId: string, interrupt: boolean) => void
  onEdit: () => void
}) {
  const { invoke } = useHost()
  const relay = parseTaskMessage(message.text)
  const text = relay
    ? `To ${relay.name}: ${relay.body}`
    : message.joins
      ? queuedText(message, translate)
      : visibleText(message.text) || 'Attachments'
  // Steering keeps the row until the active tools finish; an idle chat sends it straight away, even with the queue paused.
  const sendNow = () => onSend(message.id, false)
  // Waiting for tools to finish is the wrong call when the turn is heading the wrong way: this steers it in at once.
  const interruptAndSend = () => onSend(message.id, true)
  const sendTip = !busyAgent
    ? translate('Send now')
    : supportsSteering
      ? translate('Send after active tools finish')
      : translate("This provider can't steer a running turn")
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: message.id,
    disabled: configuring || reorderDisabled || editing,
  })
  return (
    <div
      ref={setNodeRef}
      className={QUEUED_MESSAGE_CLASS}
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
          disabled={configuring}
          {...attributes}
          {...listeners}
        />
      )}
      <ListEnd size={15} className="queued-icon flex-none text-muted-foreground" aria-hidden="true" />
      <span className="queued-text" title={text}>
        {editing ? <span className="text-primary">{translate('Editing in the message box')} · </span> : null}
        {message.joins && busyAgent ? (
          <span className="text-muted-foreground">{translate('Goes with the next message')} · </span>
        ) : null}
        {text}
        {message.attachments?.length ? <Attachments files={message.attachments} size="small" /> : null}
      </span>
      <div className="inline-flex flex-none" title={sendTip}>
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} queued-steer gap-[5px] text-muted-foreground disabled:pointer-events-none`}
          aria-label={busyAgent ? translate('Steer') : translate('Send now')}
          disabled={configuring || editing || (busyAgent && !supportsSteering)}
          onClick={sendNow}
        >
          {busyAgent ? <CornerDownRight size={14} /> : <Send size={14} />}
        </Button>
      </div>
      <QueuedRowActions
        removeDisabled={configuring}
        editDisabled={configuring || editing || !!relay}
        onRemove={() => void act(() => invoke('agent.removeQueued', sessionId, message.id))}
        onEdit={onEdit}
        {...(busyAgent && supportsSteering ? { onSendNow: interruptAndSend } : {})}
      />
    </div>
  )
}

/** A message waiting on this device for the host to come back, after everything the host already queued. The host can't send it early. */
function OutboxRow({
  item,
  hostName,
  hostOffline,
  readOnly,
  editing,
  onEdit,
}: {
  item: OutboxItem
  hostName: string
  hostOffline: boolean
  readOnly: boolean
  /** This message is open in the message box, held on this device until it is saved or cancelled. */
  editing: boolean
  onEdit: () => void
}) {
  const host = useHost().id
  const text = visibleText(item.text) || translate('Attachments')
  const sending = item.state === 'sending',
    failed = item.state === 'failed'
  const status = sending
    ? translate('Sending…')
    : failed
      ? [unsentReason(item.error), unsentDetail(item.error)].filter(Boolean).join('\n')
      : translate('Sends when {0} is back', { 0: hostName })
  return (
    <div className={QUEUED_MESSAGE_CLASS} aria-current={editing || undefined}>
      {sending ? (
        <LoaderCircle
          size={15}
          className="queued-icon flex-none text-muted-foreground spin [animation:spin_0.9s_linear_infinite]"
          aria-hidden="true"
        />
      ) : failed ? (
        <CircleAlert size={15} className="queued-icon flex-none text-bad" aria-hidden="true" />
      ) : (
        <ListEnd size={15} className="queued-icon flex-none text-muted-foreground" aria-hidden="true" />
      )}
      <span className="queued-text" title={`${text}\n\n${status}`}>
        {editing ? <span className="text-primary">{translate('Editing in the message box')} · </span> : null}
        {text}
        {item.attachments.length ? <Attachments files={item.attachments} size="small" /> : null}
        <span className="sr-only">{status}</span>
      </span>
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
        removeDisabled={sending}
        onRemove={() => outbox(host).remove(item.id)}
        editDisabled={sending || editing || readOnly}
        onEdit={onEdit}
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
  pending,
  paused,
  hostName,
  hostOffline,
  busyAgent,
  supportsSteering,
  configuring,
  readOnly = false,
  act,
  onSend,
  editingId,
  onEdit,
  onEditPending,
}: {
  sessionId: string
  queued: QueuedMessage[]
  pending: OutboxItem[]
  paused: boolean
  hostName: string
  hostOffline: boolean
  busyAgent: boolean
  supportsSteering: boolean
  configuring: boolean
  readOnly?: boolean
  act: Act
  /** Sends a queued message now or steers it; `interrupt` stops the running turn first. */
  onSend: (messageId: string, interrupt: boolean) => void
  /** The queued or waiting message open in the message box, if any. */
  editingId: string | null
  /** Opens a queued message in the message box to change it. */
  onEdit: (message: QueuedMessage) => void
  /** Opens a message waiting on this device in the message box to change it. */
  onEditPending: (item: OutboxItem) => void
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
  const ids = queued.map((message) => message.id)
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
      title={translate('Queued messages')}
      chip={translate('Queued')}
      count={queued.length + pending.length}
      icon={<ListOrdered />}
      actions={
        paused && (
          <>
            <span className="text-muted-foreground text-caption">{translate('Paused')}</span>
            <Button
              variant="ghost"
              size="sm"
              className={GHOST_TEXT_BUTTON_CLASS}
              disabled={readOnly || configuring}
              onClick={() => {
                if (!readOnly) void act(() => invoke('agent.resumeQueue', sessionId))
              }}
            >
              {translate('Resume messages')}
            </Button>
          </>
        )
      }
    >
      <div className="message-queue-list">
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
                act={act}
                onSend={onSend}
                onEdit={() => onEdit(message)}
              />
            ))}
          </SortableContext>
        </DndContext>
        {/* Outbox messages wait on this device, after everything the host already queued. Same row, but the host can't send them early. */}
        {pending.map((item) => (
          <OutboxRow
            key={item.id}
            item={item}
            hostName={hostName}
            hostOffline={hostOffline}
            readOnly={readOnly}
            editing={editingId === item.id}
            onEdit={() => onEditPending(item)}
          />
        ))}
      </div>
    </ComposerTraySection>
  )
}
