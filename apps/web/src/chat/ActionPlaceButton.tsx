import type { ActionPlace } from '@ramu/shared/types'
import { ExternalLink, Globe, Monitor, Settings, Smartphone } from '@/icons'
import { Button } from '@/components/desktop-button'
import { notifyError } from './Notifications'
import { errorText } from '../lib/errors'
import { useWorkspace } from '../workspace/workspace'
import { openActionPlace } from './openActionPlace'

const ICONS = { url: ExternalLink, browser: Globe, computer: Monitor, device: Smartphone, settings: Settings }

/** The button that takes the person where a thread asked them to act, labeled by the agent (Sign in, Open checkout). */
export function ActionPlaceButton({
  place,
  taskId,
  ws,
  showThread,
  size = 'sm',
}: {
  place: ActionPlace
  taskId: string
  /** Another host's thread passes null: the workspace on screen is not its own. */
  ws?: ReturnType<typeof useWorkspace> | null
  showThread?: () => void
  size?: 'sm' | 'xs'
}) {
  const own = useWorkspace()
  const workspace = ws === undefined ? own : ws
  const Icon = ICONS[place.kind]
  return (
    <Button
      size={size}
      title={place.kind === 'url' ? place.url : undefined}
      onClick={() =>
        void openActionPlace(place, { taskId, ws: workspace, showThread }).catch((error) =>
          notifyError(errorText(error)),
        )
      }
    >
      <Icon size={14} aria-hidden="true" />
      {place.label}
    </Button>
  )
}
