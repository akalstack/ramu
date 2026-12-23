import type { AgentSessionInfo } from '@ramu/shared/types'
import { MAX_COMPUTER_TEXT, type ComputerAction } from '@ramu/shared/computerBridge'
import { z } from 'zod'
import { imageFallback, showsImageResults } from './evidence'
import type { ComputerService } from './service'
import { ComputerRefusal, ComputerWaited, type ComputerObservation, type ComputerSession } from './session'

/** How long an action's screen gets to show its result before it is captured for the agent. */
const ACTION_SETTLE_MS = 300

/** One run's session on one screen, and the service that holds it. */
export interface RunScreen {
  live: AgentSessionInfo
  found: ComputerSession
  service: ComputerService
}

const coord = z.number().int().min(0).max(100000)
const observationId = z
  .string()
  .uuid()
  .optional()
  .describe(
    'The latest observationId, from observing the screen or the previous action on it. Omit after observing to use the current observation.',
  )

/** What each action takes, the same on a computer and on a test device. */
export const SCREEN_INPUT = {
  coord,
  point: { observationId, x: coord, y: coord },
  text: { observationId, text: z.string().min(1).max(MAX_COMPUTER_TEXT) },
  key: {
    observationId,
    key: z.string().min(1).max(40),
    modifiers: z
      .array(z.enum(['Alt', 'Control', 'Meta', 'Shift']))
      .max(4)
      .optional(),
  },
  scroll: {
    observationId,
    x: coord.optional(),
    y: coord.optional(),
    dx: z.number().int().min(-10000).max(10000).default(0),
    dy: z.number().int().min(-10000).max(10000).default(0),
  },
  drag: { observationId, fromX: coord, fromY: coord, toX: coord, toY: coord },
  ref: z
    .string()
    .regex(/^@?e\d{1,6}(?:~s\d{1,6})?$/)
    .optional(),
}

/**
 * Observing and acting on a screen, shared by the computer and test device tools. `pick` names the run's screen for
 * each call and refuses when there is none; run identity comes from the provider connection, never from arguments.
 */
export function screenActions(pick: () => RunScreen) {
  const formatObservation = async (
    { live, service }: RunScreen,
    frame: ComputerObservation,
    extra: Record<string, unknown> = {},
  ) => {
    const path = showsImageResults(live.provider)
      ? null
      : await service.evidence.write(live.taskId, frame.capture).catch(() => null)
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            ...extra,
            observationId: frame.id,
            width: frame.width,
            height: frame.height,
            scale: frame.scale,
            capturedAt: frame.capturedAt,
            ...(frame.capture.window ? { window: frame.capture.window } : {}),
            ...(frame.capture.windows ? { windows: frame.capture.windows } : {}),
            ...(frame.capture.text ? { accessibility: frame.capture.text } : {}),
            ...imageFallback(live.provider, frame.capture, path),
          }),
        },
        { type: 'image' as const, data: frame.capture.data, mimeType: frame.capture.mimeType },
      ],
    }
  }
  /** A fresh capture for the run: its observationId, the screenshot and, when there is one, the accessibility text. */
  const capture = async (
    screen: RunScreen,
    extra: Record<string, unknown> = {},
    signal?: AbortSignal,
    window?: number,
  ) => {
    const frame = await screen.found.observe(screen.live.id, signal, window)
    return formatObservation(screen, frame, {
      ...extra,
      ...(window && frame.capture.window !== window
        ? { note: 'That window is not open any more, so this is the app’s front window.' }
        : {}),
    })
  }
  return {
    /** Waits in line while another thread drives the target, honouring the tool call's cancellation. */
    observe: async ({ window }: { window?: number }, extra?: { signal?: AbortSignal }) => {
      const screen = pick()
      // Control ends with each run but the grant stays, and opening would take it up again without asking.
      if (screen.found.state.controller.kind === 'none') {
        screen.service.rememberAccessRun(screen.live.taskId, screen.live.id)
        screen.found.open(screen.live.id)
      }
      return capture(screen, {}, extra?.signal, window)
    },
    /**
     * Runs one action, then returns the screen it left (reusing any capture returned by the backend), so the next action
     * needs no separate observation. When post-action capture is refused (the person took control, say) the action still
     * stands and the agent observes before going on. An action that had to wait its turn returns the screen as it is
     * now instead, since what the agent saw before is out of date.
     */
    act: async (id: string | undefined, action: ComputerAction, signal?: AbortSignal) => {
      const screen = pick()
      const resolvedId = id ?? screen.found.currentObservationId()
      if (!resolvedId) throw new ComputerRefusal('Observe the screen first before acting.')
      let returned: ComputerObservation | null
      try {
        returned = await screen.found.act(screen.live.id, resolvedId, action, signal)
      } catch (error) {
        if (!(error instanceof ComputerWaited)) throw error
        return capture(screen, { done: false, next: error.message }, signal)
      }
      if (returned) return formatObservation(screen, returned, { done: true })
      await new Promise((resolve) => setTimeout(resolve, ACTION_SETTLE_MS))
      try {
        return await capture(screen, { done: true })
      } catch {
        const next = { done: true, next: 'Observe the screen before the next action.' }
        return { content: [{ type: 'text' as const, text: JSON.stringify(next) }] }
      }
    },
  }
}
