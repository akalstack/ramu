import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { VoiceCapability } from '@ramu/shared/voice/engine'
import { micControl, type VoiceSettings } from '@ramu/shared/voice/settings'

const ready: VoiceCapability = { readiness: 'ready', languages: ['en-US'], onDevice: true }
const speech = vi.hoisted(() => ({ check: vi.fn(), values: new Map<string, string>() }))
vi.mock('../src/voice/desktopEngine', () => ({
  createDesktopVoiceEngine: () => ({ capture: {}, transcriber: { capability: speech.check } }),
}))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => speech.values.get(key) ?? null,
    setItem: (key: string, value: string) => speech.values.set(key, value),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/telemetry', () => ({ reportFeature: vi.fn() }))

const fakeDocument = { nodeType: 9, addEventListener() {}, removeEventListener() {} }
const container = {
  nodeType: 1,
  nodeName: 'DIV',
  tagName: 'DIV',
  ownerDocument: fakeDocument,
  addEventListener() {},
  removeEventListener() {},
}
const roots: Root[] = []
const on: VoiceSettings = { enabled: true, language: 'system' }
let useVoiceCapability: typeof import('../src/voice/useDictation').useVoiceCapability

/** Mounts one composer's microphone and records what each of its renders would draw. */
function composer(settings = on) {
  const drawn: string[] = []
  const Probe = () => {
    drawn.push(micControl(settings, useVoiceCapability(settings)).kind)
    return null
  }
  act(() => {
    const root = createRoot(container as unknown as Element)
    roots.push(root)
    root.render(createElement(Probe))
  })
  return drawn
}
const focus = () => act(async () => void window.dispatchEvent(new Event('focus')))
const settle = () => act(async () => {})

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: fakeDocument, HTMLIFrameElement: class {} }))
  speech.check.mockReset().mockResolvedValue(ready)
  speech.values.clear()
  ;({ useVoiceCapability } = await import('../src/voice/useDictation'))
})
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  vi.unstubAllGlobals()
})

it('draws the button in the first render of the next composer, and after an app start', async () => {
  const first = composer()
  expect(first[0]).toBe('hidden')
  await settle()
  expect(first.at(-1)).toBe('record')
  expect(composer()[0]).toBe('record')
  // Any other name is refused by the desktop's device store and lost at the next start.
  expect([...speech.values.keys()]).toEqual(['ramu.voice-capability'])

  vi.resetModules()
  ;({ useVoiceCapability } = await import('../src/voice/useDictation'))
  speech.check.mockReturnValue(new Promise(() => {}))
  expect(composer()).toEqual(['record'])
})

it('keeps the button through a failed or unchanged check and follows a real change', async () => {
  const drawn = composer()
  await settle()
  const renders = drawn.length
  await focus()
  speech.check.mockRejectedValueOnce(new Error('helper timed out'))
  await focus()
  expect(drawn).toHaveLength(renders)

  speech.check.mockResolvedValue({ ...ready, readiness: 'permission-denied' })
  await focus()
  expect(drawn.at(-1)).toBe('blocked')
  expect(composer()[0]).toBe('blocked')
})

it('hides at once when dictation is off', async () => {
  composer()
  await settle()
  expect(composer({ ...on, enabled: false })).toEqual(['hidden'])
})

it('asks once more when something may have changed during a running check', async () => {
  let answer = (_: VoiceCapability) => {}
  speech.check.mockReturnValueOnce(new Promise<VoiceCapability>((resolve) => (answer = resolve)))
  composer()
  await focus()
  expect(speech.check).toHaveBeenCalledTimes(1)
  await act(async () => answer(ready))
  expect(speech.check).toHaveBeenCalledTimes(2)
})
