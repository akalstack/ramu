import { useEffect } from 'react'
import { surfaceOfTool, type LiveSurfaceKind } from '@ramu/shared/liveView'
import { ramuTool } from '@ramu/shared/chat/ramuTools'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { followLiveUse } from './liveViewStore'

/**
 * Keeps a Float the person opened on this thread on the browser, computer or test device its agent used last. The
 * agent's use never opens anything: the thread's trays above the message box say what it uses, with Open and Float.
 */
export function useFollowLiveUse({ taskId, sessionId }: { taskId: string | undefined; sessionId: string }) {
  const { id: hostId } = useHost()
  const runtime = useHostRuntime()
  useEffect(() => {
    if (!taskId) return
    const calls = new Map<string, LiveSurfaceKind>()
    return runtime.on('agent:event', ({ sessionId: from, event }) => {
      if (from !== sessionId || event.agentId) return
      if (event.kind === 'tool-use') {
        const kind = surfaceOfTool(ramuTool(event)?.name ?? event.name)
        if (kind) calls.set(event.toolUseId, kind)
      } else if (event.kind === 'tool-result' && !event.running) {
        // A refused or failed call showed nothing new.
        const kind = calls.get(event.toolUseId)
        calls.delete(event.toolUseId)
        if (kind && !event.isError) followLiveUse(hostId, taskId, kind)
      }
    })
  }, [taskId, sessionId, hostId, runtime])
}
