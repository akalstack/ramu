import { afterEach, describe, expect, it } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { OcuBackend } from '../src/computer/ocu'
import { ComputerService } from '../src/computer/service'
import { registerComputerTools } from '../src/computer/tools'
import { CANVAS, CHAT, fewFiles, SETTINGS } from './fixtures/appTrees'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(16, 1)]).toString('base64')
type Call = { name: string; arguments: Record<string, unknown> }
type Part = { type: string; text?: string }

/** The real tools over a stand-in for the engine, which shows `tree` until an action is answered with another. */
async function setup(tree: string, answer: (call: Call) => string | Error | undefined = () => undefined) {
  const calls: Call[] = []
  const screen = { tree }
  const backend = new OcuBackend(
    () => '/bin/ocu',
    async () => ({
      callTool: async (request: Call) => {
        if (request.name === 'list_windows') return { content: [{ type: 'text', text: '{"windows":[]}' }] }
        if (request.name !== 'get_app_state') {
          calls.push(request)
          const next = answer(request)
          if (next instanceof Error) return { isError: true, content: [{ type: 'text', text: next.message }] }
          if (next) screen.tree = next
        }
        const limit = request.arguments.max_tree_nodes as number | undefined
        const text = limit ? screen.tree.split('\n').slice(0, 4).join('\n') : screen.tree
        return {
          content: [
            { type: 'text', text },
            { type: 'image', data: png },
          ],
        }
      },
      close: async () => {},
    }),
  )
  const computer = new ComputerService(backend)
  const session = computer.grant('thread', {
    target: { id: 'app:App', kind: 'app', name: 'App' },
    observe: true,
    input: true,
  })
  const source = {
    id: 'run',
    taskId: 'thread',
    provider: 'claude-code',
    state: 'running',
    settings: { access: 'full' },
  } as AgentSessionInfo
  const server = new McpServer({ name: 'ramu', version: 'test' })
  registerComputerTools(
    server,
    computer,
    source,
    () => source,
    () => true,
  )
  const client = new Client({ name: 'test', version: 'test' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  cleanup.push(async () => {
    computer.revoke('thread')
    await client.close()
    await server.close()
  })
  const use = async (name: string, args: Record<string, unknown> = {}) => {
    const { content, isError } = (await client.callTool({ name: `computer_${name}`, arguments: args })) as {
      content: Part[]
      isError?: boolean
    }
    const words = content.filter((part) => part.type === 'text').map((part) => part.text ?? '')
    return {
      isError: !!isError,
      picture: content.some((part) => part.type === 'image'),
      head: isError ? {} : (JSON.parse(words[0]!) as Record<string, unknown>),
      text: words.slice(isError ? 0 : 1).join('\n'),
    }
  }
  return { use, calls, screen, backend, session }
}

describe('looking at an app', () => {
  it('shows the picture once, then only when it is asked for', async () => {
    const { use } = await setup(SETTINGS)
    const first = await use('observe')
    expect(first).toMatchObject({ picture: true, head: { width: expect.any(Number) } })
    expect(first.text).toContain('[20] button "Join"')
    const next = await use('observe')
    expect(next.picture).toBe(false)
    expect(next.head).not.toHaveProperty('width')
    expect((await use('observe', { picture: true })).picture).toBe(true)
  })

  it('leaves the picture out at first when told to, and keeps it for an app that says little', async () => {
    expect((await (await setup(SETTINGS)).use('observe', { picture: false })).picture).toBe(false)
    const { use } = await setup(CANVAS)
    await use('observe')
    expect(await use('observe')).toMatchObject({ picture: true, head: { outlineNote: expect.any(String) } })
  })

  it('reads one part, or what has some words, in a later look', async () => {
    const { use, screen } = await setup(fewFiles(['a.pdf', 'b.pdf']))
    await use('observe')
    screen.tree = fewFiles(['new.pdf', 'a.pdf', 'b.pdf'])
    const part = await use('observe', { section: 11 })
    expect(part.text).toContain('b.pdf')
    expect(part.text).not.toContain('a.pdf')
    expect((await use('observe', { find: 'new.pdf' })).text).toContain('[8] text field = "new.pdf"')
    expect((await use('observe', { section: 900 })).isError).toBe(true)
  })
})

describe('acting on a control by its ref', () => {
  it('presses it and answers with what changed, without a picture', async () => {
    const { use, calls } = await setup(SETTINGS, () =>
      SETTINGS.replace('Firewall_Toggle, Value: 1', 'Firewall_Toggle, Value: 0'),
    )
    await use('observe')
    const after = await use('click', { ref: 11 })
    expect(calls).toEqual([{ name: 'click', arguments: { app: 'App', element_index: '11' } }])
    expect(after).toMatchObject({ picture: false, head: { done: true, observationId: expect.any(String) } })
    expect(after.text).toBe('- [11] switch "Firewall" (on)\n+ [11] switch "Firewall" (off)')
  })

  it('reads the app again when a viewer’s short look came between, and finds the same row', async () => {
    const { use, calls, screen, backend } = await setup(fewFiles(['a.pdf', 'b.pdf']))
    await use('observe')
    screen.tree = fewFiles(['new.pdf', 'a.pdf', 'b.pdf'])
    await backend.capture({ id: 'app:App', kind: 'app', name: 'App' }, { forViewer: true })
    await use('click', { ref: 11, clickCount: 2 })
    expect(calls[0]!.arguments).toEqual({ app: 'App', element_index: '16', click_count: 2 })
  })

  it('does nothing when the control is gone, was never shown, or the engine refused it', async () => {
    const { use, calls, screen, backend } = await setup(
      fewFiles(['a.pdf', 'b.pdf']),
      () => new Error('element 2 is disabled, so nothing was sent.'),
    )
    await use('observe')
    expect((await use('click', { ref: 77 })).text).toMatch(/not in the latest observation/)
    expect((await use('click', { ref: 2 })).text).toMatch(/disabled.*Nothing was done/)
    // A refusal keeps the observation, so the agent can go on from it.
    screen.tree = fewFiles(['a.pdf'])
    await backend.capture({ id: 'app:App', kind: 'app', name: 'App' }, { forViewer: true })
    expect((await use('click', { ref: 11 })).text).toMatch(/gone or changed/)
    expect(calls).toHaveLength(1)
  })

  it('refuses a ref of an older observation', async () => {
    const { use, calls } = await setup(SETTINGS)
    const { head } = await use('observe')
    await use('observe')
    expect((await use('click', { ref: 11, observationId: head.observationId })).text).toMatch(/out of date/)
    expect(calls).toEqual([])
  })

  it('types into a field it clicked first, and not when the focus went elsewhere', async () => {
    const focusOn = (ref: number) => SETTINGS.replace(/element is .*$/, `element is ${ref} text field.`)
    const { use, calls } = await setup(SETTINGS, () => focusOn(3))
    await use('observe')
    expect((await use('type', { ref: 3, text: 'dns' })).isError).toBe(false)
    expect(calls.map((call) => call.name)).toEqual(['click', 'type_text'])
    await use('observe')
    expect((await use('type', { ref: 17, text: 'x' })).text).toMatch(/did not take the focus, so nothing was typed/)
    expect(calls.map((call) => call.name)).toEqual(['click', 'type_text', 'click'])
  })

  it('replaces what a field holds, empties it, and scrolls the part it names', async () => {
    const { use, calls } = await setup(SETTINGS)
    await use('observe')
    await use('type', { ref: '17', text: 'budi', clear: true })
    await use('type', { ref: 17, text: '', clear: true })
    await use('scroll', { ref: 4, dy: 600 })
    expect(calls).toEqual([
      { name: 'set_value', arguments: { app: 'App', element_index: '17', value: 'budi' } },
      { name: 'set_value', arguments: { app: 'App', element_index: '17', value: '' } },
      { name: 'scroll', arguments: { app: 'App', element_index: '4', direction: 'down', pages: 1 } },
    ])
  })

  it('takes a point only from a picture, and answers it with one', async () => {
    const { use, calls } = await setup(CHAT)
    await use('observe', { picture: false })
    expect((await use('click', { x: 1, y: 1 })).text).toMatch(/without a picture/)
    expect(calls).toEqual([])
    await use('observe', { picture: true })
    expect((await use('click', { x: 1, y: 1 })).picture).toBe(true)
    expect(calls[0]!.arguments).toMatchObject({ x: 1, y: 1, click_method: 'sky_click' })
  })
})
