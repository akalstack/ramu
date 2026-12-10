import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ComputerNotRun,
  type ComputerAction,
  type ComputerBackend,
  type ComputerCapture,
  type ComputerTarget,
} from '@ramu/shared/computerBridge'
import { SCREEN_ERRORS, screenViewerProblem } from '@ramu/shared/screenViewerProblem'
import { ComputerService } from '../src/computer/service'
import { ComputerRefusal } from '../src/computer/session'
import { forViewer } from '../src/computer/screenErrors'

const target: ComputerTarget = { id: 'display:main', kind: 'display', name: 'Main display' }

/** A backend whose capture and input fail with what a tool would print. */
const failing = (capture: unknown, perform: unknown): ComputerBackend => ({
  status: () => ({ available: true, computer: { id: 'a', name: 'Mac' } }),
  capture: async (): Promise<ComputerCapture> => {
    throw capture
  },
  perform: async (_target: ComputerTarget, _action: ComputerAction) => {
    throw perform
  },
  releaseInput: () => {},
})

afterEach(() => vi.restoreAllMocks())

describe('errors a viewer sees', () => {
  it('keeps the host’s own refusals and the shared failure words as they are', () => {
    const refusal = new ComputerRefusal('This computer session was closed.')
    expect(forViewer(refusal, 'frame')).toBe(refusal)
    const locked = new ComputerNotRun('This Mac is locked, so its main display cannot be seen or controlled.')
    expect(forViewer(locked, 'frame')).toBe(locked)
    const grant = new Error(SCREEN_ERRORS.screenRecording)
    expect(forViewer(grant, 'frame')).toBe(grant)
  })

  it('logs a tool’s raw failure and sends the viewer the shared words instead', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = new Error('Command failed: xcrun simctl io 42 screenshot\nInvalid device: 42')
    const shown = forViewer(raw, 'frame')
    expect(shown.message).toBe(SCREEN_ERRORS.capture)
    expect(shown.cause).toBe(raw)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Invalid device'))
    expect(screenViewerProblem(shown)).toEqual({ text: SCREEN_ERRORS.capture, next: 'retry' })
  })

  it('reports a failed input of unknown outcome in plain words, without the tool’s output', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const service = new ComputerService(failing(new Error('x'), new Error('The input helper stopped.')))
    const session = service.grant('thread', { target, observe: true, input: true })
    const failure = session.humanInput('phone', session.state.generation, { kind: 'key', key: 'a' })
    await expect(failure).rejects.toBeInstanceOf(ComputerRefusal)
    await expect(failure).rejects.toThrow(SCREEN_ERRORS.input)
  })

  it('passes a missing Accessibility grant through, so the viewer can offer to open settings', async () => {
    const service = new ComputerService(failing(new Error('x'), new Error(SCREEN_ERRORS.accessibility)))
    const session = service.grant('thread', { target, observe: true, input: true })
    const failure = session.humanInput('phone', session.state.generation, { kind: 'click', x: 1, y: 1 })
    await expect(failure).rejects.toThrow(SCREEN_ERRORS.accessibility)
    expect(screenViewerProblem(await failure.catch((error: unknown) => error)).next).toBe('settings')
  })

  it('stops showing a capture failure once the next capture works, so Retry recovers the screen', async () => {
    let fail = true
    const backend: ComputerBackend = {
      ...failing(null, null),
      capture: async () => {
        if (fail) throw new Error(SCREEN_ERRORS.screenRecording)
        return { mimeType: 'image/jpeg', data: 'AA==', width: 4, height: 3, scale: 1 }
      },
    }
    const session = new ComputerService(backend).grant('thread', { target, observe: true, input: true })
    await expect(session.view()).rejects.toThrow(SCREEN_ERRORS.screenRecording)
    fail = false
    await expect(session.view()).resolves.toMatchObject({ width: 4, height: 3 })
  })
})
