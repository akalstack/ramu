import { Button } from '@/components/desktop-button'
import { ArrowLeft } from '@/icons'
import { useHost } from '../workspace/HostProvider'
import { t } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'

/** Back from a helper's session to the thread that started it. */
export function HelperBreadcrumb({ parentId }: { parentId: string }) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  return (
    <div className="px-3 pt-2">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 text-muted-foreground hover:text-foreground"
        onClick={() => {
          void invoke('agent.get', parentId)
            .then((parent) => {
              ws.openTask(parent.taskId)
              ws.openView(parent.taskId, { kind: 'agent', sessionId: parent.id })
            })
            .catch((error) => notifyError(errorText(error)))
        }}
      >
        <ArrowLeft size={14} />
        {t('Back to parent thread')}
      </Button>
    </div>
  )
}
