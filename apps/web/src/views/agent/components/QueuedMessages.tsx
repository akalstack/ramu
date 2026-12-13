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
import { steerWaitLine, type AgentStep } from '@ramu/shared/chat/agentActivity'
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
        aria-label={translate('Drop this waiting message')}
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

/**
 * What a queued row says about when it goes: Send now steers it in after the running tools, Send when done waits for the
 * turn to end. While it is being sent or held for an edit, that instead.
 */
export function queuedModeLabel(
  message: QueuedMessage,
  busyAgent: boolean,
  step: AgentStep | null | undefined,
): { label: string; tip?: string } {
  if (message.sending) return { label: translate('Sending…') }
  if (message.held) return { label: translate('Held while editing') }
  if (message.mode === 'steer') {
    const line = steerWaitLine(step)
    return {
      label: translate('Send now'),
      tip: line.detail ? translate('Waiting for {0}', { 0: line.detail }) : translate(line.text, line.values),
    }
  }
  if (message.joins && busyAgent) return { label: translate('Goes with the next message') }
  return { label: translate('Send when done'), ...(busyAgent ? { tip: translate('Sends when this turn ends') } : {}) }
}

/**
 * A message waiting on the host for the agent: queued for when the turn is done, or a steer for after its running
 * tools. It stays here, not in the transcript, until the agent takes it.
 */
function HostQueuedRow({
  message,
  sessionId,
  busyAgent,
  supportsSteering,
  configuring,
  reorderDisabled,
  editing,
  leaving,
  step,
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
  /** What the running turn is doing, named by a steer's tooltip. */
  step: AgentStep | null
  act: Act
  /** Sends a queued message now or steers it; `interrupt` stops the running turn first. */
  onSend: (messageId: string, interrupt: boolean) => void
  onEdit: () => void
  onRemoved: () => void
}) {
  const { invoke } = useHost()
  const steer = message.mode === 'steer'
  const mode = queuedModeLabel(message, busyAgent, step)
  const locked = configuring || leaving || !!message.sending
  const relay = parseTaskMessage(message.text)
  const text = relay
    ? `To ${relay.name}: ${relay.body}`
    : message.joins
      ? queuedText(message, translate)
      : visibleText(message.text) || 'Attachments'
  // A queued row steers in once the active tools finish; an idle chat sends it straight away, even with the queue
  // paused. A steer already waits for those tools, so its button sends it at once, stopping the running tool.
  const sendNow = () => onSend(message.id, busyAgent && steer)
  // Waiting for tools to finish is the wrong call when the turn is heading the wrong way: this steers it in at once.
  const interruptAndSend = () => onSend(message.id, true)
  const sendTip = !busyAgent
    ? translate('Send now')
    : !supportsSteering
      ? translate("This provider can't steer a running turn")
      : steer
        ? translate('Send it now, without waiting for the running tool')
        : translate('Send after active tools finish')
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: message.id,
    disabled: locked || reorderDisabled || editing,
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
          disabled={locked}
          {...attributes}
          {...listeners}
        />
      )}
      {steer ? (
        <CornerDownRight size={15} className="queued-icon flex-none text-muted-foreground" aria-hidden="true" />
      ) : (
        <ListEnd size={15} className="queued-icon flex-none text-muted-foreground" aria-hidden="true" />
      )}
      <span className="queued-text" title={text}>
        {editing ? <span className="text-primary">{translate('Open in the message box')} · </span> : null}
        {text}
        {message.attachments?.length ? <Attachments files={message.attachments} size="small" /> : null}
      </span>
      <span className="queued-mode" title={mode.tip}>
        {mode.label}
      </span>
      <div className="inline-flex flex-none" title={sendTip}>
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} queued-steer gap-[5px] text-muted-foreground disabled:pointer-events-none`}
          aria-label={busyAgent && !steer ? translate('Steer') : translate('Send now')}
          disabled={locked || editing || !!message.held || (busyAgent && !supportsSteering)}
          onClick={sendNow}
        >
          {busyAgent && !steer ? <CornerDownRight size={14} /> : <Send size={14} />}
        </Button>
      </div>
      <QueuedRowActions
        removeDisabled={locked}
        editDisabled={locked || editing || !!relay}
        onRemove={() => {
          onRemoved()
          void act(() => invoke('agent.removeQueued', sessionId, message.id))
        }}
        onEdit={onEdit}
        {...(busyAgent && supportsSteering && !steer ? { onSendNow: interruptAndSend } : {})}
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
        {editing ? <span className="text-primary">{translate('Open in the message box')} · </span> : null}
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
  step = null,
  leaving = new Set(),
  onRemoved,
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
  /** The host's queue, with any row it just let go of still drawn until its message is in the transcript. */
  queued: QueuedMessage[]
  /** What the running turn is doing, named by a steer's tooltip. */
  step?: AgentStep | null
  /** Rows the host let go of, drawn until their message is in the transcript. */
  leaving?: ReadonlySet<string>
  /** The person removed a row: it leaves at once. */
  onRemoved: (messageId: string) => void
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
                leaving={leaving.has(message.id)}
                step={step}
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
