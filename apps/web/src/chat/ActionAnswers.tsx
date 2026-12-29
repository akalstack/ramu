import { useSyncExternalStore } from 'react'
import type { ActionPlace } from '@ramu/shared/types'
import { actionLook, actionOpened, actionProgress, sendAction, subscribeActions } from '@ramu/shared/chat/answerRow'
import { ACTION_CANT, ACTION_DONE } from '@ramu/shared/chat/questions'
import type { RowActionRequest } from '@ramu/shared/chat/threadRowView'
import { ExternalLink, Globe, Monitor, Settings, Smartphone } from '@/icons'
import { Button } from '@/components/desktop-button'
import { notifyError } from './Notifications'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { openActionPlace } from './openActionPlace'

const ICONS = { url: ExternalLink, browser: Globe, computer: Monitor, device: Smartphone, settings: Settings }

/** A `request_action` question's answers reach the agent in English, and read in the person's language. */
const actionAnswerLabel = (label: string) =>
  label === ACTION_DONE ? t('Done') : label === ACTION_CANT ? t("I can't") : label

/** The button that takes the person where a thread asked them to act, labeled by the agent (Sign in, Open checkout). */
function ActionPlaceButton({
  place,
  taskId,
  ws,
  showThread,
  main,
  onOpened,
}: {
  place: ActionPlace
  taskId: string
  /** Another host's thread passes null: the workspace on screen is not its own. */
  ws?: ReturnType<typeof useWorkspace> | null
  showThread?: () => void
  /** Going there is the next step, so the button stands out. */
  main: boolean
  onOpened: () => void
}) {
  const own = useWorkspace()
  const workspace = ws === undefined ? own : ws
  const Icon = ICONS[place.kind]
  return (
    <Button
      size="sm"
      variant={main ? 'default' : 'secondary'}
      className="min-w-0 shrink"
      title={place.kind === 'url' ? place.url : place.label}
      onClick={() =>
        void openActionPlace(place, { taskId, ws: workspace, showThread }).then(onOpened, (error) =>
          notifyError(errorText(error)),
        )
      }
      data-row-place=""
    >
      <Icon size={14} aria-hidden="true" />
      <span className="truncate">{place.label}</span>
    </Button>
  )
}

const LOOK = { main: 'default', plain: 'secondary', quiet: 'ghost' } as const

/**
 * A request to act, wherever it shows: where to go and its answers in one row, each sent at once. A long label shortens
 * so the answers keep their place, and what stands out moves without anything changing size.
 */
export function ActionAnswers({
  request,
  taskId,
  ws,
  onOpenThread,
  disabled,
}: {
  request: RowActionRequest
  taskId: string
  ws?: ReturnType<typeof useWorkspace> | null
  onOpenThread?: () => void
  disabled?: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const { opened, sending, error } = useSyncExternalStore(subscribeActions, () => actionProgress(request.requestId))
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-1.5" data-action-answers="">
      <div className="flex min-w-0 items-center gap-1.5">
        <ActionPlaceButton
          place={request.place}
          taskId={taskId}
          ws={ws}
          showThread={onOpenThread}
          main={!opened}
          onOpened={() => actionOpened(request.requestId)}
        />
        {request.answers.map((answer) => (
          <Button
            key={answer}
            size="sm"
            variant={LOOK[actionLook(answer, opened)]}
            className="flex-none"
            disabled={disabled || sending !== null}
            onClick={() =>
              void sendAction(request.requestId, answer, () =>
                invoke('agent.replyQuestion', request.sessionId, request.requestId, { [request.key]: answer }),
              )
            }
            data-row-answer={answer}
          >
            {sending === answer ? t('Sending…') : actionAnswerLabel(answer)}
          </Button>
        ))}
      </div>
      {error && (
        <p className="m-0 text-caption text-bad wrap-anywhere" role="alert">
          {t(errorText(error))}
        </p>
      )}
    </div>
  )
}
