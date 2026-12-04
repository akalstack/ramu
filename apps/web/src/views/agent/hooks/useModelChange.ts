import type { AgentSessionInfo, AgentSettings } from '@ramu/shared/types'
import { useHost } from '../../../workspace/HostProvider'
import { notifyError } from '../../../chat/Notifications'
import { errorText } from '../../../workspace/TaskPane'
import { useJsonDraft } from '../../../composer/useJsonDraft'

/**
 * Settings changes made in the controls under the message box. They stay pending until the next message, except
 * while the agent is working or held at a usage limit, when they take effect right away.
 */
export function useModelChange({
  sessionId,
  setSession,
  applyNow,
}: {
  sessionId: string
  setSession: (session: AgentSessionInfo) => void
  /** The agent is working or held at a usage limit, so a change is sent to the host now rather than with the next message. */
  applyNow: boolean
}) {
  const { invoke, id: host } = useHost()
  // A choice waiting for the next message is a draft like the text: it survives switching chats and restarting.
  const [pendingSettings, setPendingSettings] = useJsonDraft<AgentSettings | null>(
    `model:${sessionId}`,
    host,
    null,
    (value): value is AgentSettings | null =>
      value === null ||
      (typeof value === 'object' &&
        typeof (value as AgentSettings).provider === 'string' &&
        typeof (value as AgentSettings).access === 'string'),
    (value) => value === null,
  )
  // While the agent is working, a model change takes effect right away and the run continues with the new settings.
  // The model bar hands over one change when the slider is released.
  const changeSettings = (next: AgentSettings) => {
    setPendingSettings(next)
    if (!applyNow) return
    void invoke('agent.configure', sessionId, next).then(
      (updated) => {
        setSession(updated)
        setPendingSettings((current) => (current === next ? null : current))
      },
      (error) => {
        setPendingSettings(null)
        notifyError(errorText(error), 'Model')
      },
    )
  }
  return { pendingSettings, setPendingSettings, changeSettings }
}
