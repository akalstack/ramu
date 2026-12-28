import type { ReactNode } from 'react'
import { BellRing, CalendarClock } from '@/icons'
import type { MessageOrigin } from '@ramu/shared/types'
import { messageSender, senderLabel, senderName } from '@ramu/shared/chat/messageSender'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { t, useLanguage } from '../../../i18n'
import { IncomingMessage } from '../../../chat/IncomingMessage'
import { InlineAction } from '@/components/inline-action'
import { openRoutineBeside, showRoutine } from '../../../routines/routineLinks'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * A message Ramu sent the thread by itself. A routine's words are what the person wrote for it, so they show whole under
 * the routine's name. Ramu's own notice (a check failed, a review came) says to the person what happened and keeps the
 * instructions the agent read behind Show more, since they are written for the agent. A message whose news the person
 * sees elsewhere (a command's row) is left out.
 */
export function RamuEventRow({
  from,
  at,
  status,
  steered,
  follows,
  here,
}: {
  from: Extract<MessageOrigin, { kind: 'ramu' }>
  at?: number
  /** Where the message stands while it waits, or its actions. */
  status?: ReactNode
  steered?: boolean
  follows?: boolean
  /** The thread whose transcript shows it, so its routine opens beside it. */
  here?: string
}) {
  useLanguage()
  const sender = messageSender(from) as Extract<ReturnType<typeof messageSender>, { kind: 'ramu' | 'routine' }>
  // Written for the agent: only news the person sees nowhere else shows.
  if (!ramuMessageShown(from)) return null
  const shared = { name: senderName(sender, t), at, status, steered, follows }
  const detail = from.detail ?? ''
  if (sender.kind === 'routine')
    return (
      <IncomingMessage
        {...shared}
        label={senderLabel(sender, t)}
        icon={<CalendarClock />}
        sender={sender.routineId ? <RoutineLink id={sender.routineId} name={sender.name} here={here} /> : undefined}
        text={detail}
        data-incoming-kind="routine"
      />
    )
  const summary = t(from.title, from.values)
  return (
    <IncomingMessage
      {...shared}
      label={`${senderLabel(sender, t)}: ${summary}`}
      icon={<BellRing />}
      text={summary}
      read={detail}
      data-incoming-kind="ramu"
    />
  )
}

/** The routine's name, opening it. */
function RoutineLink({ id, name, here }: { id: string; name: string; here?: string }) {
  const ws = useWorkspace()
  return (
    <InlineAction
      tone="muted"
      className="font-medium text-foreground"
      title={t('Open routine')}
      onClick={() => (here ? openRoutineBeside(ws, here, id) : showRoutine(ws, id))}
    >
      {name}
    </InlineAction>
  )
}
