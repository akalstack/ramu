import type { AgentSessionInfo } from '@ramu/shared/types'
import { MAX_COMPUTER_TEXT, type ComputerAction } from '@ramu/shared/computerBridge'
import { z } from 'zod'
import { imageFallback, showsImageResults } from './evidence'
import {
  outlineChanges,
  outlineLine,
  renderOutline,
  type OutlineNode,
  type OutlineRequest,
  type OutlineView,
} from '@ramu/shared/screenOutline'
import { relocate } from './appTree'
import type { ComputerService } from './service'
import { ComputerRefusal, ComputerWaited, type ComputerObservation, type ComputerSession } from './session'

/** How long an action's screen gets to show its result before it is captured for the agent. */
const ACTION_SETTLE_MS = 300
/** Between two looks while waiting for words to come or go. */
const WAIT_LOOK_MS = 500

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
  /** A control of the outline. A test device's own way to write it, `e12`, stands for the same number. */
  ref: z
    .union([z.number().int().min(0).max(99_999_999), z.string().regex(/^(?:\d{1,8}|@?e\d{1,6}(?:~s\d{1,6})?)$/)])
    .transform(String)
    .optional()
    .describe('The [ref] of a control in the latest observation.'),
}

/** How the agent wants to see the screen. */
export interface ObserveView extends OutlineRequest {
  picture?: boolean
  /** After an action: only what it changed, when that says enough. */
  changes?: boolean
}

const includes = (outline: OutlineNode[], words: string) =>
  outline.some((node) => outlineLine(node).toLowerCase().includes(words.trim().toLowerCase()))

function read(
  outline: OutlineNode[],
  before: OutlineNode[] | null,
  request: OutlineRequest,
  changes?: boolean,
): OutlineView & { changed?: string } {
  if (changes && before) {
    const lines = outlineChanges(before, outline)
    if (lines)
      return {
        outline: lines.join('\n'),
        changed: lines.length
          ? 'only what changed; every other ref is as it was, for this observationId'
          : 'nothing changed yet; every ref is as it was, for this observationId',
      }
  }
  if (request.section === undefined || !before) return renderOutline(outline, { ...request, whole: true })
  const section = relocate(before, request.section, outline)
  if (section === null)
    throw new ComputerRefusal(`What had ref ${request.section} is gone or changed. Observe without section.`)
  return renderOutline(outline, { ...request, section, whole: true })
}

/** What an agent may ask of a look, the same on a computer and on a test device. */
export const OBSERVE_INPUT = {
  section: z.number().int().min(0).max(999_999).optional().describe('Only the part with this ref.'),
  from: z.number().int().min(0).max(100_000).optional().describe('Continue at this line, as omitted says.'),
  find: z.string().min(1).max(200).optional().describe('Only lines with these words, and what they stand in.'),
  picture: z.boolean().optional().describe('Whether to return a screenshot; decided for you when omitted.'),
}

/**
 * Observing and acting on a screen, shared by the computer and test device tools. `pick` names the run's screen for
 * each call and refuses when there is none; run identity comes from the provider connection, never from arguments.
 */
export function screenActions(pick: () => RunScreen) {
  const formatObservation = async (
    { live, found, service }: RunScreen,
    frame: ComputerObservation,
    extra: Record<string, unknown> = {},
    { picture, changes, ...request }: ObserveView = {},
  ) => {
    const { outline } = frame.capture
    const before = found.lastRead(live.id)
    const enough = !!outline && !frame.capture.tellsLittle
    // The first look shows the app as a person sees it. After that the outline stands in for it wherever it can.
    const pictured = !outline || (picture ?? (!before || !enough))
    found.shown(live.id, frame, pictured)
    if (outline) {
      const { omitted = [], changed, ...view } = read(outline, before, request, changes)
      let text = view.outline
      if (frame.capture.outlineCut) {
        const { find, section } = request
        const more =
          find && section === undefined && !includes(outline, find)
            ? await found.search(live.id, frame.id, find).catch((error: unknown) => {
                if (error instanceof ComputerRefusal) throw error
                return null
              })
            : null
        if (more?.nodes.length) text = more.nodes.map((node) => outlineLine(node)).join('\n')
        if (more) {
          if (more.cut) omitted.push('the search stopped before the end of a very large window, so there may be more')
        } else omitted.push('some elements of a very large window: find words that are not here to search for them')
      }
      const path =
        pictured && !showsImageResults(live.provider)
          ? await service.evidence.write(live.taskId, frame.capture).catch(() => null)
          : null
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              ...extra,
              app: found.target.name,
              ...(pictured ? { picture: true } : {}),
              observationId: frame.id,
              ...(pictured ? { width: frame.width, height: frame.height } : {}),
              ...(frame.capture.window ? { window: frame.capture.window } : {}),
              ...(frame.capture.windows ? { windows: frame.capture.windows } : {}),
              ...(frame.capture.selected ? { selected: frame.capture.selected } : {}),
              ...(omitted.length ? { omitted } : {}),
              ...(changed ? { outline: changed } : {}),
              ...(enough
                ? {}
                : { outlineNote: 'This screen says little about its controls. Use x and y from the picture.' }),
              ...(pictured ? imageFallback(live.provider, frame.capture, path) : {}),
            }),
          },
          ...(text ? [{ type: 'text' as const, text }] : []),
          ...(pictured ? [{ type: 'image' as const, data: frame.capture.data, mimeType: frame.capture.mimeType }] : []),
        ],
      }
    }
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
            ...imageFallback(live.provider, frame.capture, path),
          }),
        },
        { type: 'image' as const, data: frame.capture.data, mimeType: frame.capture.mimeType },
      ],
    }
  }
  /** A fresh capture for the run: its observationId, what the agent reads of it and, when it is wanted, the picture. */
  const capture = async (
    screen: RunScreen,
    extra: Record<string, unknown> = {},
    signal?: AbortSignal,
    window?: number,
    view: ObserveView = {},
  ) => {
    const frame = await screen.found.observe(screen.live.id, signal, window)
    const gone = window && frame.capture.window !== window
    return formatObservation(
      screen,
      frame,
      { ...extra, ...(gone ? { note: 'That window is not open any more, so this is the app’s front window.' } : {}) },
      view,
    )
  }
  return {
    /** Waits in line while another thread drives the target, honouring the tool call's cancellation. */
    observe: async ({ window, ...view }: { window?: number } & ObserveView, extra?: { signal?: AbortSignal }) => {
      const screen = pick()
      // Control ends with each run but the grant stays, and opening would take it up again without asking.
      if (screen.found.state.controller.kind === 'none') {
        screen.service.rememberAccessRun(screen.live.taskId, screen.live.id)
        screen.found.open(screen.live.id)
      }
      return capture(screen, {}, extra?.signal, window, view)
    },
    /**
     * Looks until some words are on the screen, or with `gone` until they are not. What a field was filled with counts
     * like any other words, since the outline shows it.
     */
    waitFor: async (
      { text, gone, timeoutMs }: { text: string; gone?: boolean; timeoutMs: number },
      extra?: { signal?: AbortSignal },
    ) => {
      const words = text.trim()
      const until = Date.now() + timeoutMs
      for (;;) {
        const screen = pick()
        const frame = await screen.found.observe(screen.live.id, extra?.signal)
        const { outline } = frame.capture
        // A read that failed shows nothing, which is not the same as words that went away.
        const there = !!outline && includes(outline, words)
        const matched = gone ? !!outline && !there : there
        if (matched || Date.now() >= until || extra?.signal?.aborted)
          return formatObservation(screen, frame, { matched }, { changes: true })
        await new Promise((resolve) => setTimeout(resolve, WAIT_LOOK_MS))
      }
    },
    /**
     * Runs one action, then returns the screen it left (reusing any capture returned by the backend), so the next action
     * needs no separate observation. When post-action capture is refused (the person took control, say) the action still
     * stands and the agent observes before going on. An action that had to wait its turn returns the screen as it is
     * now instead, since what the agent saw before is out of date.
     */
    act: async (
      id: string | undefined,
      wanted: ComputerAction | ((screen: ComputerSession) => ComputerAction),
      signal?: AbortSignal,
    ) => {
      const screen = pick()
      const action = typeof wanted === 'function' ? wanted(screen.found) : wanted
      const resolvedId = id ?? screen.found.currentObservationId()
      if (!resolvedId) throw new ComputerRefusal('Observe the screen first before acting.')
      let returned: ComputerObservation | null
      // Who points at the picture goes on from the picture; who names a control reads what came of it.
      const aimed = 'x' in action ? action.x !== undefined : action.kind === 'drag' && !action.named
      const view: ObserveView = { changes: true, ...(aimed ? { picture: true } : {}) }
      try {
        returned = await screen.found.act(screen.live.id, resolvedId, action, signal)
      } catch (error) {
        if (!(error instanceof ComputerWaited)) throw error
        return capture(screen, { done: false, next: error.message }, signal)
      }
      if (returned) return formatObservation(screen, returned, { done: true }, view)
      await new Promise((resolve) => setTimeout(resolve, ACTION_SETTLE_MS))
      try {
        return await capture(screen, { done: true }, undefined, undefined, view)
      } catch {
        const next = { done: true, next: 'Observe the screen before the next action.' }
        return { content: [{ type: 'text' as const, text: JSON.stringify(next) }] }
      }
    },
  }
}
