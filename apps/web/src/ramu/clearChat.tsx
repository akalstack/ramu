import { useState, type ReactNode } from 'react'
import { notify } from '@/components/app-toaster'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { isMainChat } from '@ramu/shared/workThreads'

/** The chat to clear by its thread: the main chat or a topic's chat. */
interface ClearTarget {
  taskId: string
}

/**
 * Clear for Ramu's main chat or a topic's chat, the same from its menu, ⌘K and `/clear`: it asks first (and says a
 * running turn stops), the host puts the conversation away where session_search still finds it, and a toast's Undo
 * brings it back.
 */
export function useClearChat(): { ask: (target: ClearTarget) => void; dialog: ReactNode } {
  const [target, setTarget] = useState<ClearTarget | null>(null)
  return {
    ask: setTarget,
    // The workspace is read only while asking, so a chat view holding this does not render on every change.
    dialog: target && <ClearChatDialog taskId={target.taskId} onClose={() => setTarget(null)} />,
  }
}

function ClearChatDialog({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const task = ws.task(taskId)
  const topic = !!task && !isMainChat(task)
  const working = task?.status === 'running' || task?.status === 'needs-input'
  const clear = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await host.invoke('ramuChat.clear', taskId)
      onClose()
      if (!result.cleared) return
      notify.add({
        timeout: TOAST_MS.info,
        title: topic ? t('Topic chat cleared') : t('Main chat cleared'),
        actionProps: {
          children: t('Undo'),
          onClick: () =>
            void host.invoke('ramuChat.undoClear', taskId).catch((cause) => notifyError(errorText(cause), t('Undo'))),
        },
      })
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={topic ? t('Clear this topic’s chat?') : t('Clear the main chat?')}
      confirmLabel={working ? t('Stop and clear') : t('Clear')}
      danger
      busy={busy}
      error={error}
      onConfirm={() => void clear()}
      onCancel={onClose}
    >
      <p className="text-control text-muted-foreground">
        {t('Ramu starts a fresh conversation. Undo brings it back.')}
        {working && ` ${t('Ramu is working on a reply; clearing stops it.')}`}
      </p>
    </Dialog>
  )
}
