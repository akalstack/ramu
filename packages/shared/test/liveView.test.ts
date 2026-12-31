import { expect, it } from 'vitest'
import { liveMethodAllowed, livePlacement, livePosition, liveState, liveSurface, surfaceOfTool } from '../src/liveView'

it('follows computer use, then the first tab, and keeps a pin only while that surface exists', () => {
  const tabs = [
    { id: 'a', host: true },
    { id: 'b', host: false },
  ]
  expect(liveSurface({}, { computer: true, tabs })).toEqual({ kind: 'computer' })
  expect(liveSurface({}, { computer: false, tabs })).toEqual({ kind: 'browser', tabId: 'a', host: true })
  expect(liveSurface({ pinned: { kind: 'browser', tabId: 'b', host: false } }, { computer: true, tabs })).toEqual({
    kind: 'browser',
    tabId: 'b',
    host: false,
  })
  expect(
    liveSurface({ pinned: { kind: 'browser', tabId: 'gone', host: true } }, { computer: false, tabs: [] }),
  ).toBeNull()
})

it('says in words whether the agent needs the person', () => {
  const task = (patch: object) =>
    ({ status: 'idle', executionState: 'idle', waitingUntil: null, ...patch }) as Parameters<typeof liveState>[0]
  expect(liveState(task({ status: 'needs-input' }))).toBe('needs-you')
  expect(liveState(task({ status: 'running' }))).toBe('working')
  expect(liveState(task({ waitingUntil: 5 }))).toBe('waiting')
  expect(liveState(task({ status: 'ready-for-review' }))).toBe('finished')
  expect(liveState(undefined)).toBe('idle')
})

it('keeps a dragged view where it was dropped, inside the window, as the window resizes', () => {
  const bounds = { width: 1000, height: 800, margin: 16, top: 56 }
  const size = { width: 320, height: 300 }
  // Untouched, it sits in the bottom-right corner.
  expect(livePlacement(undefined, bounds, size)).toEqual({ left: 664, top: 484 })
  const dropped = livePosition(340, 270, bounds, size)
  expect(livePlacement(dropped, bounds, size)).toEqual({ left: 340, top: 270 })
  // Dragged past an edge, it stops at the edge.
  expect(livePosition(-200, 5000, bounds, size)).toEqual({ x: 0, y: 1 })
  // A wider window keeps it at the same share of the free space.
  expect(livePlacement(dropped, { ...bounds, width: 1648 }, size).left).toBe(664)
})

it('shows the test device beside the computer, by itself only when there is no computer', () => {
  const none = { tabs: [] }
  expect(liveSurface({}, { computer: true, device: true, ...none })).toEqual({ kind: 'computer' })
  expect(liveSurface({}, { computer: false, device: true, ...none })).toEqual({ kind: 'device' })
  const pinned = { kind: 'device' as const }
  expect(liveSurface({ pinned }, { computer: true, device: true, ...none })).toEqual(pinned)
  // A device that went away gives its place to what is still there.
  expect(liveSurface({ pinned }, { computer: true, device: false, ...none })).toEqual({ kind: 'computer' })
})

it('lets the live view window watch and stop, and nothing else', () => {
  // `computer.revoke` is its Stop; the others find the thread's browser tabs.
  for (const method of [
    'computer.frame',
    'computer.revoke',
    'hostBrowser.status',
    'browser.activity',
    'agent.stop',
    'browser.preview',
    'live.open',
  ])
    expect(liveMethodAllowed(method)).toBe(true)
  for (const method of [
    'agent.submit',
    'computer.grant',
    'computer.input',
    'browser.takeControl',
    'files.write',
    'live.window',
    'settings.app.set',
  ])
    expect(liveMethodAllowed(method)).toBe(false)
})

it('knows which calls use a surface, however the provider names them', () => {
  expect(surfaceOfTool('mcp__ramu__browser_click')).toBe('browser')
  expect(surfaceOfTool('computer_observe')).toBe('computer')
  expect(surfaceOfTool('ramu__test_device_tap')).toBe('device')
  expect(surfaceOfTool('test_device_open')).toBe('device')
  for (const name of ['browser_status', 'browser_close', 'browser_present', 'computer_status', 'test_device_list'])
    expect(surfaceOfTool(name)).toBeNull()
  expect(surfaceOfTool('Bash')).toBeNull()
})

it('follows what the agent used last, and its own tab, unless the person chose a surface', () => {
  const tabs = [
    { id: 'mine', host: true, controller: 'human' as const },
    { id: 'its', host: true, controller: 'agent' as const },
  ]
  const all = { computer: true, device: true, tabs }
  expect(liveSurface({ used: 'browser' }, all)).toEqual({ kind: 'browser', tabId: 'its', host: true })
  expect(liveSurface({ used: 'device' }, all)).toEqual({ kind: 'device' })
  expect(liveSurface({ used: 'computer' }, all)).toEqual({ kind: 'computer' })
  expect(liveSurface({ used: 'browser', pinned: { kind: 'computer' } }, all)).toEqual({ kind: 'computer' })
  expect(liveSurface({ used: 'browser' }, { ...all, tabs: [] })).toEqual({ kind: 'computer' })
})
