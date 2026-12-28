import { afterEach, describe, expect, it } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { OcuBackend, type OcuTool } from '../src/computer/ocu'
import { ComputerService } from '../src/computer/service'
import { registerComputerTools } from '../src/computer/tools'
import { CANVAS, CHAT, fewFiles, SETTINGS, textEdit } from './fixtures/appTrees'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(16, 1)]).toString('base64')
type Call = { name: string; arguments: Record<string, unknown> }
type Part = { type: string; text?: string }

/** The real tools over a stand-in for the engine, which shows `tree` until an action is answered with another. */
async function setup(
  tree: string,
  answer: (call: Call) => string | Error | undefined = () => undefined,
  tools?: OcuTool[],
) {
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
          if (next && request.name === 'query') return { content: [{ type: 'text', text: next }] }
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
      ...(tools ? { listTools: async () => ({ tools }) } : {}),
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

const tool = (name: string, args: string[], required: string[]): OcuTool => ({
  name,
  inputSchema: { properties: Object.fromEntries(args.map((arg) => [arg, {}])), required },
})
/** What release 1.1.2 has of the tools only some releases have. */
const OLDER = [
  tool('query', ['app', 'text', 'role', 'exact', 'limit', 'max_nodes', 'window_id'], ['app']),
  tool('perform_secondary_action', ['app', 'element_index', 'action'], ['app', 'element_index', 'action']),
  tool('scroll', ['app', 'element_index', 'direction', 'pages'], ['app', 'element_index', 'direction']),
]
const NEWER = [
  ...OLDER.slice(0, 2),
  tool('scroll', ['app', 'element_index', 'direction', 'pages', 'x', 'y', 'scroll_mode'], ['app', 'direction']),
  tool(
    'select_text',
    ['app', 'element_index', 'text', 'prefix', 'suffix', 'selection'],
    ['app', 'element_index', 'text'],
  ),
]

describe('the other things a control can do', () => {
  it('does one the outline named, and nothing else', async () => {
    const { use, calls } = await setup(fewFiles(['a.pdf']), undefined, OLDER)
    expect((await use('observe')).text).toMatch(/\[6\] row.* can: Expand/)
    expect((await use('action', { ref: 6, action: 'Delete' })).text).toMatch(/It can: Expand/)
    expect((await use('action', { ref: 2, action: 'Expand' })).isError).toBe(true)
    expect(calls).toEqual([])
    expect((await use('action', { ref: 6, action: 'Expand' })).head).toMatchObject({ done: true })
    expect(calls).toEqual([
      { name: 'perform_secondary_action', arguments: { app: 'App', element_index: '6', action: 'Expand' } },
    ])
  })

  it('stops with the person in control, like any other action', async () => {
    const { use, calls, session } = await setup(fewFiles(['a.pdf']), undefined, NEWER)
    await use('observe')
    session.takeControl('phone')
    expect((await use('action', { ref: 6, action: 'Expand' })).isError).toBe(true)
    expect((await use('select', { ref: 8, text: 'a' })).isError).toBe(true)
    expect(calls).toEqual([])
  })
})

describe('selecting words', () => {
  it('selects them, or puts the cursor beside them', async () => {
    const { use, calls } = await setup(SETTINGS, undefined, NEWER)
    await use('observe')
    await use('select', { ref: 17, text: 'in', prefix: 'd' })
    await use('select', { ref: 17, text: 'dina', cursor: 'after' })
    expect(calls.map((call) => call.arguments)).toEqual([
      { app: 'App', element_index: '17', text: 'in', prefix: 'd' },
      { app: 'App', element_index: '17', text: 'dina', selection: 'cursor_after' },
    ])
  })

  it('says why it did nothing: repeated words, a password, or a release that cannot', async () => {
    const repeated = await setup(
      SETTINGS,
      () => new Error('select_text found 2 matches in element 17; provide prefix or suffix to disambiguate the target'),
      NEWER,
    )
    await repeated.use('observe')
    expect((await repeated.use('select', { ref: 17, text: 'a' })).text).toMatch(/prefix or suffix.*Nothing was done/)
    expect((await repeated.use('select', { ref: 18, text: 'a' })).text).toMatch(/password/)
    expect(repeated.calls).toHaveLength(1)
    const older = await setup(SETTINGS, undefined, OLDER)
    await older.use('observe')
    expect((await older.use('select', { ref: 17, text: 'a' })).text).toMatch(/nothing was done.*Shift/)
    expect(older.calls).toEqual([])
  })
})

describe('finding what a very large window had no room for', () => {
  const large = `${fewFiles(['a.pdf'])}\n[Accessibility tree truncated: 1200 of 4000 nodes]`
  const answer = (matches: unknown[], truncated = false) => JSON.stringify({ matches, truncated })
  const button = { index: 1000001, role: 'AXButton', title: 'Send report', actions: ['Raise', 'Delete'] }

  it('searches the app when the outline has no match, and acts on what it finds', async () => {
    const { use, calls } = await setup(
      large,
      ({ name }) =>
        name === 'query'
          ? answer([button, { index: 1000002, role: 'AXTextField', title: 'Code', value: 'planted-secret' }])
          : undefined,
      OLDER,
    )
    const found = await use('observe', { find: 'report' })
    expect(found.text).toBe('[1000001] button "Send report" can: Delete\n[1000002] text field "Code"')
    expect(calls[0]!.arguments).toMatchObject({ app: 'App', text: 'report' })
    expect((await use('type', { ref: 1000002, text: 'x' })).text).toMatch(/only with clear/)
    expect((await use('click', { ref: 1000003 })).isError).toBe(true)
    await use('click', { ref: 1000001 })
    expect(calls.at(-1)).toEqual({ name: 'click', arguments: { app: 'App', element_index: '1000001' } })
    // It belonged to that observation.
    expect((await use('click', { ref: 1000001 })).text).toMatch(/not in the latest observation/)
  })

  it('does not search for what the outline has, nor in a window it shows whole', async () => {
    const { use, calls, screen } = await setup(large, () => answer([]), OLDER)
    await use('observe', { find: 'a.pdf' })
    screen.tree = fewFiles(['a.pdf'])
    await use('observe', { find: 'nowhere' })
    expect(calls).toEqual([])
  })

  it('says when it stopped early, and when a result is too old', async () => {
    const { use } = await setup(
      large,
      ({ name }) =>
        name === 'query'
          ? answer([button], true)
          : new Error('Query index 1000001 has expired or is no longer available; run query again in this session'),
      OLDER,
    )
    expect((await use('observe', { find: 'report' })).head.omitted).toEqual([expect.stringMatching(/may be more/)])
    expect((await use('click', { ref: 1000001 })).text).toMatch(/too old, so nothing was done/)
  })

  it('goes on without a search on a release that has none, or when it fails', async () => {
    for (const tools of [undefined, OLDER]) {
      const { use } = await setup(large, () => new Error('query failed'), tools)
      const read = await use('observe', { find: 'report' })
      expect(read.text).toMatch(/No line has/)
      expect(read.head.omitted).toEqual([expect.stringMatching(/very large window/)])
    }
  })
})

describe('scrolling at a point', () => {
  const two = '0 standard window Mail\n\t1 scroll area\n\t2 scroll area\n\t3 button Send'
  const at = { x: 1, y: 2, dy: 600 }

  it('scrolls what is under it when the app has several parts that scroll', async () => {
    const { use, calls } = await setup(two, undefined, NEWER)
    await use('observe')
    await use('scroll', at)
    expect(calls).toEqual([{ name: 'scroll', arguments: { app: 'App', x: 1, y: 2, direction: 'down', pages: 1 } }])
  })

  it('names the part itself on a release that takes no point, and when there is only one', async () => {
    for (const [tree, tools] of [
      [two, OLDER],
      ['0 standard window Mail\n\t1 scroll area', NEWER],
    ] as const) {
      const { use, calls } = await setup(tree, undefined, tools)
      await use('observe')
      await use('scroll', at)
      expect(calls[0]!.arguments).toMatchObject({ element_index: '1' })
    }
  })

  it('uses the page keys when an app with nothing that scrolls ignored it', async () => {
    const { use, calls } = await setup(CANVAS, undefined, NEWER)
    await use('observe')
    await use('scroll', at)
    expect(calls.map((call) => call.arguments.key ?? call.name)).toEqual(['scroll', 'Page_Down', 'Page_Down'])
  })
})

describe('a text control the engine shows but cannot confirm', () => {
  const refused =
    'element 2 no longer has the identity the snapshot showed, or could not be checked; call get_app_state again (nothing was sent)'
  const found = (count: number) =>
    JSON.stringify({ matches: Array.from({ length: count }, (_, at) => ({ index: 1000001 + at, role: 'AXTextArea' })) })
  const refusing = (count: number) => (call: Call) =>
    call.name === 'query' ? found(count) : call.arguments.element_index === '2' ? new Error(refused) : undefined

  it('is reached through the search when it is the only one', async () => {
    const { use, calls } = await setup(textEdit('Line 1'), refusing(1), NEWER)
    await use('observe')
    expect((await use('type', { ref: 2, text: 'New', clear: true })).head).toMatchObject({ done: true })
    expect((await use('select', { ref: 2, text: 'Line' })).head).toMatchObject({ done: true })
    expect((await use('click', { ref: 2 })).head).toMatchObject({ done: true })
    expect(
      calls.filter((call) => call.name !== 'query').map((call) => [call.name, call.arguments.element_index]),
    ).toEqual(
      ['set_value', 'select_text', 'click'].flatMap((name) => [
        [name, '2'],
        [name, '1000001'],
      ]),
    )
  })

  it('is left alone when another could be meant, or it is not a text control', async () => {
    const { use, calls } = await setup(textEdit('Line 1'), refusing(2), NEWER)
    await use('observe')
    expect((await use('click', { ref: 2 })).text).toMatch(/Nothing was done/)
    expect(calls.filter((call) => call.name === 'click')).toHaveLength(1)
    const button = await setup(SETTINGS, () => new Error(refused), NEWER)
    await button.use('observe')
    await button.use('click', { ref: 20 })
    expect(button.calls).toHaveLength(1)
  })
})
