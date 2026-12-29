import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { AgentSessionInfo } from '@ramu/shared/types'
import type { BrowserBridgeCommand, BrowserBridgeRequest } from '@ramu/shared/browserBridge'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { DesktopBrowserBroker } from '../src/browser/desktopBroker'
import { registerBrowserTools } from '../src/browser/tools'

const APP_TAB = '11111111-1111-4111-8111-111111111111'
const OLD_BACKGROUND_TAB = '22222222-2222-4222-8222-222222222222'
const NEW_BACKGROUND_TAB = '33333333-3333-4333-8333-333333333333'
const GRACE_MS = 40

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

let broker: DesktopBrowserBroker
/** What reached the desktop app and the background browser, in order. */
let inApp: BrowserBridgeCommand[]
let inBackground: BrowserBridgeCommand[]
let backgroundTabs: string[]
let answering: boolean
let client: Client
const tabInfo = (id: string) => ({ id, controller: 'none' }) as BrowserTabInfo

const openApp = (clientId: string) => {
  const { token } = broker.attach(clientId)
  tokens.set(clientId, token)
  broker.ready(clientId, token)
}
const tokens = new Map<string, string>()

beforeEach(async () => {
  inApp = []
  inBackground = []
  backgroundTabs = []
  answering = true
  broker = new DesktopBrowserBroker(
    (clientId, request: BrowserBridgeRequest) => {
      inApp.push(request.command)
      const { kind } = request.command
      if (answering)
        queueMicrotask(() =>
          broker.reply(
            clientId,
            tokens.get(clientId)!,
            request.requestId,
            kind === 'open' ? { tab: tabInfo(APP_TAB) } : kind === 'list' ? [tabInfo(APP_TAB)] : { accepted: true },
          ),
        )
      return true
    },
    1000,
    {
      selected: () => !broker.isReady(),
      native: () => true,
      hasTab: (_thread, id) => backgroundTabs.includes(id),
      tabs: () => backgroundTabs.map(tabInfo),
      status: () => ({ available: true, location: 'execution-host-chromium' }),
      request: async (_thread, _run, command) => {
        inBackground.push(command)
        if (command.kind === 'list') return backgroundTabs.map(tabInfo)
        if (command.kind !== 'open') return { accepted: true }
        backgroundTabs.push(NEW_BACKGROUND_TAB)
        return { tab: tabInfo(NEW_BACKGROUND_TAB) }
      },
      endRun: () => {},
    },
    undefined,
    GRACE_MS,
  )
  const source = {
    id: 'run',
    taskId: 'thread',
    cwd: '/checkout',
    provider: 'codex',
    state: 'running',
    settings: { provider: 'codex', model: 'model', access: 'full' },
  } as unknown as AgentSessionInfo
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const integrated = { agentBrowser: 'integrated' as const, providerOverrides: {}, defaultProfileId: 'default' }
  registerBrowserTools(
    server,
    broker,
    source,
    () => source,
    integrated,
    () => true,
  )
  client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  cleanup.push(async () => {
    await client.close()
    await server.close()
  })
})

const use = async (name: string, args: Record<string, unknown> = {}) => {
  const answer = await client.callTool({ name, arguments: args })
  return {
    failed: answer.isError === true,
    text: (answer.content as { text: string }[]).map((part) => part.text).join('\n'),
  }
}
const open = () => use('browser_open', { url: 'http://127.0.0.1:5190/' })

it('opens a page with the app closed before the run, and says once that sign-ins are separate', async () => {
  const first = await open()
  expect(first).toMatchObject({ failed: false })
  expect(first.text).toContain('website sign-ins are separate')
  expect((await use('browser_list')).text).not.toContain('sign-ins')
  expect(inBackground.map((command) => command.kind)).toEqual(['open', 'snapshot', 'list'])
})

it('goes on in the background browser when the app closes during the run', async () => {
  openApp('app')
  expect((await open()).text).not.toContain('sign-ins')
  broker.detach('app')
  const next = await open()
  expect(next).toMatchObject({ failed: false })
  expect(next.text).toContain('website sign-ins are separate')
  expect(broker.status('thread', 'run')).toMatchObject({ location: 'execution-host-chromium' })
  expect((await use('browser_click', { snapshot: 1, ref: 1 })).failed).toBe(false)
  expect(inBackground.at(-1)).toMatchObject({ kind: 'click', tabId: NEW_BACKGROUND_TAB })
})

it('never sends an action meant for a page that closed with the app to another page', async () => {
  // A page from an earlier turn is open in the background browser and would be the only one to pick.
  backgroundTabs = [OLD_BACKGROUND_TAB]
  openApp('app')
  await open()
  broker.detach('app')
  for (const args of [{ tabId: APP_TAB }, {}]) {
    const click = await use('browser_click', { ...args, snapshot: 1, ref: 1 })
    expect(click.failed).toBe(true)
    expect(click.text).toContain('closed with the Ramu app')
    expect(click.text).toContain('browser_open')
  }
  expect(inBackground.filter((command) => command.kind === 'click')).toEqual([])
})

it('keeps the "may have run" answer for an action under way when the app closes', async () => {
  openApp('app')
  await open()
  answering = false
  const click = use('browser_click', { tabId: APP_TAB, snapshot: 1, ref: 1 })
  await vi.waitFor(() => expect(inApp.at(-1)?.kind).toBe('click'))
  broker.detach('app')
  expect((await click).text).toContain('may have run')
  expect(inBackground).toEqual([])
})

it('waits for an app that reconnects at once, so the run keeps its browser and tabs', async () => {
  openApp('app')
  await open()
  broker.detach('app')
  const click = use('browser_click', { tabId: APP_TAB, snapshot: 1, ref: 1 })
  openApp('app')
  expect(await click).toMatchObject({ failed: false })
  expect(inApp.at(-1)?.kind).toBe('click')
  expect(inBackground).toEqual([])
})

it('stays in the background browser for the rest of the run when the app opens again', async () => {
  openApp('app')
  await open()
  broker.detach('app')
  await open()
  openApp('app again')
  const sent = inApp.length
  expect((await use('browser_click', { snapshot: 1, ref: 1 })).failed).toBe(false)
  expect((await use('browser_status')).text).toContain('execution-host-chromium')
  expect(inApp).toHaveLength(sent)
  // The next turn uses the app's browser, and can still reach the page it left in the background one.
  broker.endRun('thread', 'run')
  await open()
  expect(inApp.map((command) => command.kind).slice(-2)).toEqual(['open', 'snapshot'])
  await use('browser_snapshot', { tabId: NEW_BACKGROUND_TAB })
  expect(inBackground.at(-1)).toMatchObject({ kind: 'snapshot', tabId: NEW_BACKGROUND_TAB })
})

it('says that the tabs are gone when the app itself restarted, and picks none by itself', async () => {
  openApp('app')
  await open()
  broker.detach('app')
  openApp('app again')
  const click = await use('browser_click', { snapshot: 1, ref: 1 })
  expect(click.text).toContain('closed with the Ramu app')
  expect((await open()).text).toContain('restarted')
  expect((await use('browser_click', { snapshot: 1, ref: 1 })).failed).toBe(false)
  expect(inBackground).toEqual([])
})

it('ends a wait for the app with the run', async () => {
  openApp('app')
  await open()
  broker.detach('app')
  const ended = expect(broker.request('thread', 'run', { kind: 'list' })).rejects.toThrow('run stopped')
  broker.endRun('thread', 'run')
  await ended
  expect(inBackground).toEqual([])
})

it('lists the tabs of both browsers for a phone without settling where the run works', async () => {
  backgroundTabs = [OLD_BACKGROUND_TAB]
  await expect(broker.tabs('thread', 'run')).resolves.toMatchObject([{ id: OLD_BACKGROUND_TAB }])
  openApp('app')
  await expect(broker.tabs('thread', 'run')).resolves.toMatchObject([{ id: APP_TAB }, { id: OLD_BACKGROUND_TAB }])
  await open()
  expect(inApp.map((command) => command.kind).slice(-2)).toEqual(['open', 'snapshot'])
})
