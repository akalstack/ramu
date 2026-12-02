import { useEffect, useMemo, useRef } from 'react'
import { surfaceOfTool, type LiveSurfaceKind } from '@ramu/shared/liveView'
import { ramuTool } from '@ramu/shared/chat/ramuTools'
import type { AgentEvent } from '@ramu/shared/types'
import { ownHostId } from '../hosts'
import { useAppSettings } from '../settings/AppSettings'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { noteLiveRequest, showLiveUse, useLiveViewPin } from './liveViewStore'

/** The person's latest message, which a closed Float waits to change. Automatic turns and other threads send none. */
const requestOf = (events: readonly AgentEvent[]) => {
  const index = events.findLastIndex((event) => event.kind === 'user' && !event.agentId && !event.from)
  return index < 0 ? '' : String(events[index]!.at ?? index)
}

/** Floats the browser, computer or test device an agent uses in the thread on screen, when the person has Float on. */
export function useAutoFloat({
  taskId,
  sessionId,
  events,
  active,
  ownDisplay,
}: {
  taskId: string | undefined
  sessionId: string
  events: readonly AgentEvent[]
  /** The thread is on screen and this device may use its host. */
  active: boolean
  /** The thread uses this computer's whole display: the person already sees it, and Float would only show itself. */
  ownDisplay: boolean
}) {
  const { id: hostId, invoke } = useHost()
  const runtime = useHostRuntime()
  const on = useAppSettings().preferences.liveViewDesktop
  const request = useMemo(() => requestOf(events), [events])
  const pin = useLiveViewPin()
  useEffect(() => {
    if (taskId && pin) noteLiveRequest(hostId, taskId, request)
  }, [hostId, taskId, request, pin])
  const latest = useRef({ request, ownDisplay })
  latest.current = { request, ownDisplay }
  useEffect(() => {
    if (!on || !active || !taskId) return
    let live = true
    const calls = new Map<string, LiveSurfaceKind>()
    const show = async (kind: LiveSurfaceKind) => {
      // Another host's desktop browser shares no picture; a host with its own browser does.
      if (kind === 'browser' && hostId !== ownHostId()) {
        const status = await invoke('hostBrowser.status').catch(() => null)
        if (!status?.engine) return
      }
      if (live && !(kind === 'computer' && latest.current.ownDisplay))
        showLiveUse(hostId, taskId, kind, latest.current.request)
    }
    const off = runtime.on('agent:event', ({ sessionId: from, event }) => {
      if (from !== sessionId || event.agentId) return
      if (event.kind === 'tool-use') {
        const kind = surfaceOfTool(ramuTool(event)?.name ?? event.name)
        if (kind) calls.set(event.toolUseId, kind)
      } else if (event.kind === 'tool-result' && !event.running) {
        // Once the call worked there is something to show; a refused or failed one opened nothing.
        const kind = calls.get(event.toolUseId)
        calls.delete(event.toolUseId)
        if (kind && !event.isError) void show(kind)
      }
    })
    return () => {
      live = false
      off()
    }
  }, [on, active, taskId, sessionId, hostId, invoke, runtime])
}
