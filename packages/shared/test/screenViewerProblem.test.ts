import { describe, expect, it } from 'vitest'
import {
  SCREEN_ERRORS,
  SCREEN_NEXT_STEP_LABEL,
  SCREEN_SLOW_START_MS,
  SCREEN_STATE_LABEL,
  screenView,
  screenViewerProblem,
} from '../src/screenViewerProblem'
import { indonesian } from '../src/locales/id'
import { permissionRefusal } from '../src/devicePermissions'
import { COMPUTER_REFUSALS } from '../src/computerControl'

const base = { online: true, error: null, video: false, hasFrame: false, stale: false, waitedMs: 0 }

describe('screen viewer problems', () => {
  it('names each host failure with one next step and keeps what the host said as the detail', () => {
    expect(screenViewerProblem(new Error(SCREEN_ERRORS.screenRecording))).toEqual({
      text: SCREEN_ERRORS.screenRecording,
      next: 'settings',
    })
    expect(screenViewerProblem('Allow Accessibility for Ramu in System Settings → Privacy & Security.')).toMatchObject({
      text: SCREEN_ERRORS.accessibility,
      next: 'settings',
      detail: 'Allow Accessibility for Ramu in System Settings → Privacy & Security.',
    })
    expect(screenViewerProblem('The test device is gone. Open a new one with test_device_open.')).toMatchObject({
      next: 'close',
    })
    expect(screenViewerProblem('This computer session was closed.', { device: true }).text).toBe(
      'This test device is no longer open in this thread.',
    )
    expect(screenViewerProblem('Test devices are not set up on this host. Ask the person to set them up.').next).toBe(
      'settings',
    )
    expect(screenViewerProblem('This Mac is locked, so its main display cannot be seen or controlled.').next).toBe(
      'retry',
    )
  })

  it('never shows a tool’s raw output, and offers it only as the detail', () => {
    const raw = 'Command failed: xcrun simctl io 1234 screenshot --type=png /tmp/x\nInvalid device: 1234'
    const problem = screenViewerProblem(new Error(raw))
    expect(problem.text).toBe(SCREEN_ERRORS.capture)
    expect(problem.next).toBe('retry')
    expect(problem.detail).toBe(raw)
    const odd = screenViewerProblem(new Error('TypeError: Cannot read properties of undefined (reading x)'))
    expect(odd.text).not.toMatch(/undefined/)
    expect(odd.detail).toMatch(/undefined/)
  })

  it('strips the desktop’s IPC wrapper before reading the host’s words', () => {
    expect(
      screenViewerProblem(`Error invoking remote method 'ramu:invoke': Error: ${SCREEN_ERRORS.accessibility}`),
    ).toEqual({ text: SCREEN_ERRORS.accessibility, next: 'settings' })
  })

  it('offers Reconnect for a host out of reach, however the connection says it', () => {
    expect(screenViewerProblem(new Error('Connection lost before the host answered')).next).toBe('reconnect')
    expect(screenViewerProblem(Object.assign(new Error('x'), { notSent: true })).next).toBe('reconnect')
  })

  it('says an input’s outcome is unknown without offering to send it again', () => {
    expect(screenViewerProblem('The input may or may not have run (driver lost).')).toMatchObject({
      text: SCREEN_ERRORS.input,
      next: null,
    })
  })

  it('leaves this device’s permission and control refusals in their own words, settled beside them', () => {
    const refusal = permissionRefusal('computer')
    expect(screenViewerProblem(refusal)).toEqual({ text: refusal, next: null })
    expect(screenViewerProblem(COMPUTER_REFUSALS['handoff-required']).next).toBeNull()
  })

  it('has Indonesian for every message, step and state it can show', () => {
    const copy = [
      ...Object.values(SCREEN_ERRORS),
      ...Object.values(SCREEN_NEXT_STEP_LABEL),
      ...Object.values(SCREEN_STATE_LABEL),
      ...[
        'Command failed: x',
        'Unknown method computer.frame',
        'Connection lost before the host answered',
        'This Mac is locked.',
        'This Mac is showing its login window.',
        'The test device is gone.',
        'This computer session was closed.',
        'Test devices are turned off on this host.',
        'Too many viewers are watching this computer.',
        'Turn on computer use in Settings first.',
      ].map((message) => screenViewerProblem(message).text),
      screenViewerProblem('This computer session was closed.', { device: true }).text,
      ...[
        { ...base, online: false },
        { ...base, hasFrame: true, stale: true },
        { ...base, waitedMs: SCREEN_SLOW_START_MS },
      ].map((input) => screenView(input).problem!.text),
    ]
    expect(copy.filter((text) => !indonesian[text])).toEqual([])
  })
})

describe('screen view state', () => {
  it('connects, then shows the picture, then says when it stops updating', () => {
    expect(screenView(base)).toMatchObject({ state: 'connecting', problem: null })
    expect(screenView({ ...base, hasFrame: true })).toMatchObject({ state: 'live', problem: null })
    expect(screenView({ ...base, video: true })).toMatchObject({ state: 'video', problem: null })
    expect(screenView({ ...base, hasFrame: true, stale: true })).toMatchObject({
      state: 'stalled',
      problem: { next: 'retry' },
    })
  })

  it('never spins forever: a slow first picture offers Retry', () => {
    expect(screenView({ ...base, waitedMs: SCREEN_SLOW_START_MS - 1 }).state).toBe('connecting')
    expect(screenView({ ...base, waitedMs: SCREEN_SLOW_START_MS })).toMatchObject({
      state: 'slow',
      problem: { next: 'retry' },
    })
  })

  it('puts a lost host ahead of an error, and an error ahead of an old picture', () => {
    const error = new Error(SCREEN_ERRORS.screenRecording)
    expect(screenView({ ...base, online: false, error }).problem?.next).toBe('reconnect')
    expect(screenView({ ...base, error, hasFrame: true, stale: true })).toMatchObject({
      state: 'problem',
      label: 'Not available',
      problem: { next: 'settings' },
    })
  })
})
