import { afterEach, describe, expect, it } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { ComputerAction, ComputerBackend } from '@ramu/shared/computerBridge'
import { outlineLine, renderOutline } from '@ramu/shared/screenOutline'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { ComputerService } from '../src/computer/service'
import { registerDeviceActionTools } from '../src/testDevice/actionTools'
import { parseSnapshot } from '../src/testDevice/agentDevice'
import { deviceOutline, tellsLittle } from '../src/testDevice/deviceOutline'
import { ANDROID_SIGN_IN, GAME, IOS_SIGN_IN, LONG_LIST } from './fixtures/deviceTrees'

const outlineOf = (nodes: object[]) => deviceOutline(parseSnapshot(JSON.stringify({ data: { nodes } })), 3)
const lines = (nodes: object[]) => outlineOf(nodes).map((node) => outlineLine(node))

describe('a test device’s screen as an outline', () => {
  it('reads the same on iOS and Android, without the keyboard’s keys and the system’s bars', () => {
    expect(lines(IOS_SIGN_IN)).toEqual([
      '[1] group "Shop"',
      '  [3] navigation bar "Sign in"',
      '    [4] button "Back"',
      '  [5] heading "Welcome back"',
      '  [6] text field "Email" = "dina@example.com"',
      '  [7] password field "Password" (focused)',
      '  [8] switch "Remember me" (on)',
      '  [9] button "Sign in" (disabled)',
      'keyboard',
    ])
    expect(lines(ANDROID_SIGN_IN)).toEqual([
      '[1] group "Shop"',
      '  [4] toolbar "Sign in"',
      '    [5] button "Back"',
      '  [6] heading "Welcome back"',
      '  [7] text field "Email" = "dina@example.com"',
      '  [8] password field "Password" (focused)',
      '  [9] switch "Remember me" (on)',
      '  [10] button "Sign in" (disabled)',
      'keyboard',
    ])
  })

  it('never carries what a password field holds', () => {
    expect(JSON.stringify([outlineOf(IOS_SIGN_IN), outlineOf(ANDROID_SIGN_IN)])).not.toContain('hunter2')
  })

  it('shows the first of a long list, says there is more to scroll to, and finds the rest by words', () => {
    const nodes = outlineOf(LONG_LIST)
    const { outline } = renderOutline(nodes, { whole: true, budget: 4000 })
    expect(outline).toContain('[2] table (more below)')
    expect(outline).toMatch(/… 1\d\d more: read with section=2/)
    expect(renderOutline(nodes, { find: 'Message 120' }).outline).toContain('[360] cell "Message 120"')
  })

  it('knows a screen that says nothing about what it draws', () => {
    expect(tellsLittle(outlineOf(GAME))).toBe(true)
    expect(tellsLittle(outlineOf(IOS_SIGN_IN))).toBe(false)
  })
})

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

/** The real tools over a pretend device that shows `screen.nodes`. */
async function setup(nodes: object[]) {
  const screen = { nodes, looks: 0 }
  const performed: ComputerAction[] = []
  const backend: ComputerBackend = {
    status: () => ({ available: true, computer: { id: 'test-device:thread', name: 'iPhone' } }),
    capture: async () => {
      screen.looks++
      const outline = outlineOf(screen.nodes)
      return {
        mimeType: 'image/png',
        data: 'AA==',
        width: 1206,
        height: 2622,
        scale: 3,
        ...(outline.length ? { outline } : {}),
        ...(tellsLittle(outline) ? { tellsLittle: true as const } : {}),
      }
    },
    perform: async (_target, action) => void performed.push(action),
    releaseInput: () => {},
  }
  const devices = new ComputerService(backend)
  const target = { id: 'test-device', kind: 'display' as const, name: 'iPhone' }
  devices.grant('thread', { target, observe: true, input: true })
  const live = { id: 'run', taskId: 'thread', provider: 'claude-code', state: 'running' } as AgentSessionInfo
  const server = new McpServer({ name: 'ramu', version: 'test' })
  registerDeviceActionTools(server, devices, () => live)
  const client = new Client({ name: 'test', version: 'test' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  cleanup.push(async () => {
    devices.revoke('thread')
    await client.close()
    await server.close()
  })
  const use = async (name: string, args: Record<string, unknown> = {}) => {
    const { content, isError } = (await client.callTool({ name: `test_device_${name}`, arguments: args })) as {
      content: { type: string; text?: string }[]
      isError?: boolean
    }
    const words = content.flatMap((part) => (part.type === 'text' ? [part.text ?? ''] : []))
    return {
      isError: !!isError,
      picture: content.some((part) => part.type === 'image'),
      head: isError ? {} : (JSON.parse(words[0]!) as Record<string, unknown>),
      text: words.slice(isError ? 0 : 1).join('\n'),
    }
  }
  return { use, screen, performed }
}

describe('the device tools', () => {
  it('answer a tap with what changed, and with a picture only at first or on request', async () => {
    const { use, screen, performed } = await setup(IOS_SIGN_IN)
    expect((await use('observe')).picture).toBe(true)
    screen.nodes = IOS_SIGN_IN.map((node) => (node.ref === 'e8' ? { ...node, value: '0' } : node))
    const after = await use('tap', { ref: 'e8' })
    expect(performed).toEqual([{ kind: 'click', ref: 'e8' }])
    expect(after.picture).toBe(false)
    expect(after.text).toBe('- [8] switch "Remember me" (on)\n+ [8] switch "Remember me" (off)')
    expect((await use('observe', { picture: true })).picture).toBe(true)
    expect((await use('tap', { ref: 99 })).text).toMatch(/not in the latest observation/)
  })

  it('drag from one control to another, and refuse a point without a picture', async () => {
    const { use, performed } = await setup(IOS_SIGN_IN)
    await use('observe', { picture: false })
    expect((await use('drag', { fromRef: 5, toX: 1, toY: 1 })).text).toMatch(/without a picture/)
    await use('drag', { fromRef: 5, toRef: 9 })
    expect(performed).toEqual([{ kind: 'drag', fromX: 588, fromY: 396, toX: 588, toY: 1116, named: true }])
  })

  it('wait for words to come and to go', async () => {
    const { use, screen } = await setup(IOS_SIGN_IN)
    await use('observe')
    setTimeout(() => (screen.nodes = LONG_LIST), 300)
    expect(await use('wait', { text: 'message 3' })).toMatchObject({ head: { matched: true } })
    expect(await use('wait', { text: 'Welcome back', gone: true })).toMatchObject({ head: { matched: true } })
    const looks = screen.looks
    expect(await use('wait', { text: 'Never', timeoutMs: 100 })).toMatchObject({ head: { matched: false } })
    expect(screen.looks - looks).toBe(2)
    // A read that failed shows nothing, which does not mean the words went away.
    screen.nodes = []
    expect(await use('wait', { text: 'Message 3', gone: true, timeoutMs: 0 })).toMatchObject({
      head: { matched: false },
    })
  })
})
