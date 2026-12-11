import { describe, expect, it, vi } from 'vitest'
import type { PickPoll } from '@ramu/shared/browserPick'
import { executeBrowserBridge } from '../src/main/browserBridge'
import { BrowserRuntime, LOCAL_DEVICE, type GuestFactory, type GuestPage } from '../src/main/browserRuntime'

const element: Extract<PickPoll, { status: 'picked' }>['element'] = {
  url: 'https://a.test/',
  title: 'Page',
  tag: 'button',
  label: '<button.primary>',
  selector: '[data-testid="save"]',
  html: '<button class="primary" data-testid="save">Save</button>',
  text: 'Save',
  styles: { display: 'inline-block', color: 'rgb(255, 255, 255)' },
  box: { x: 10, y: 20, width: 80, height: 32 },
  spacing: { margin: [0, 0, 0, 0], border: [1, 1, 1, 1], padding: [4, 12, 4, 12] },
}

/** A page whose picker answers `polls` in turn, then keeps answering the last one. */
function setup(polls: PickPoll[]) {
  const pages: (GuestPage & { pick: ReturnType<typeof vi.fn> })[] = []
  const factory: GuestFactory = {
    create() {
      let url = ''
      let next = 0
      const page = {
        load: vi.fn(async (to: string) => {
          url = to
        }),
        url: () => url,
        title: () => 'Page',
        back: vi.fn(),
        forward: vi.fn(),
        reload: vi.fn(),
        inspect: vi.fn(async () => ({ url, title: 'Page', text: '', elements: [], truncated: false })),
        act: vi.fn(async () => ({ ok: true })),
        setHumanInput: vi.fn(),
        show: vi.fn(),
        hide: vi.fn(),
        destroy: vi.fn(),
        pick: vi.fn(async (operation: 'start' | 'poll' | 'stop'): Promise<PickPoll> => {
          if (operation !== 'poll') return { status: operation === 'start' ? 'picking' : 'idle' }
          return polls[Math.min(next++, polls.length - 1)]!
        }),
        component: vi.fn(async () => ({ name: 'Toolbar', source: '/src/Toolbar.tsx:12' })),
        crop: vi.fn(async () => ({ mimeType: 'image/jpeg' as const, data: 'AA==', width: 104, height: 56 })),
      }
      pages.push(page)
      return page
    },
    clearTemporary: () => {},
  }
  const runtime = new BrowserRuntime(factory, () => [], vi.fn())
  return { runtime, pages }
}
const user = { hostId: 'h', threadId: 't' }
const run = { ...user, runId: 'r1' }
const bridge = (runtime: BrowserRuntime, command: Parameters<typeof executeBrowserBridge>[2]['command']) =>
  executeBrowserBridge(runtime, 'h', {
    requestId: 'request',
    clientId: 'desktop',
    threadId: 't',
    runId: run.runId,
    expiresAt: Date.now() + 30_000,
    command,
  })

describe('picking an element', () => {
  it('captures the element with its component and picture, and removes the picker', async () => {
    const { runtime, pages } = setup([{ status: 'picking' }, { status: 'picked', element, marker: 'm1' }])
    const opened = await runtime.open(user, 'https://a.test/')
    const picked = await runtime.pickAsHuman(opened.tab.id, LOCAL_DEVICE, user)
    expect(picked).toEqual({
      element: { ...element, component: { name: 'Toolbar', source: '/src/Toolbar.tsx:12' } },
      image: { mimeType: 'image/jpeg', data: 'AA==', width: 104, height: 56 },
    })
    expect(pages[0]!.component).toHaveBeenCalledWith('m1')
    expect(pages[0]!.pick).toHaveBeenLastCalledWith('stop')
    expect(runtime.list(user)[0]!.picking).toBeUndefined()
    runtime.closeAll()
  })

  it('takes a tab the agent drives, as Take control does', async () => {
    const { runtime } = setup([{ status: 'picked', element, marker: 'm' }])
    const opened = await runtime.open(run, 'https://a.test/')
    expect(runtime.list(user)[0]!.controller).toBe('agent')
    await runtime.pickAsHuman(opened.tab.id, LOCAL_DEVICE, user)
    expect(runtime.list(user)[0]!.controller).toBe('human')
    runtime.closeAll()
  })

  it('ends with nothing when the person presses Escape or cancels from the pane', async () => {
    const escaped = setup([{ status: 'cancelled' }])
    const first = await escaped.runtime.open(user, 'https://a.test/')
    expect(await escaped.runtime.pickAsHuman(first.tab.id, LOCAL_DEVICE, user)).toBeNull()
    escaped.runtime.closeAll()

    const pane = setup([{ status: 'picking' }])
    const second = await pane.runtime.open(user, 'https://a.test/')
    const picking = pane.runtime.pickAsHuman(second.tab.id, LOCAL_DEVICE, user)
    await vi.waitFor(() => expect(pane.runtime.list(user)[0]!.picking).toBe(true))
    pane.runtime.cancelPick(second.tab.id, user)
    expect(await picking).toBeNull()
    pane.runtime.closeAll()
  })

  it('starts the picker again after the page navigates', async () => {
    const { runtime, pages } = setup([{ status: 'idle' }, { status: 'picked', element, marker: 'm' }])
    const opened = await runtime.open(user, 'https://a.test/')
    await runtime.pickAsHuman(opened.tab.id, LOCAL_DEVICE, user)
    expect(pages[0]!.pick.mock.calls.filter(([operation]) => operation === 'start')).toHaveLength(2)
    runtime.closeAll()
  })

  it('says picking needs the desktop browser where the page has no picker', async () => {
    const { runtime, pages } = setup([])
    const opened = await runtime.open(user, 'https://a.test/')
    delete (pages[0] as Partial<GuestPage>).pick
    await expect(runtime.pickAsHuman(opened.tab.id, LOCAL_DEVICE, user)).rejects.toThrow(/desktop app/)
    runtime.closeAll()
  })
})

describe('an agent asking the person to pick', () => {
  it('shows the request on the tab and hands the pick to that agent, with the tab back', async () => {
    const { runtime } = setup([{ status: 'picking' }, { status: 'picked', element, marker: 'm' }])
    const opened = await runtime.open(run, 'https://a.test/')
    const tabId = opened.tab.id
    expect(await bridge(runtime, { kind: 'pick', tabId, prompt: 'the Save button', waitMs: 0 })).toEqual({
      status: 'waiting',
    })
    expect(runtime.list(user)[0]!.pickRequest).toBe('the Save button')
    const asked = bridge(runtime, { kind: 'pick', tabId, prompt: 'the Save button', waitMs: 20_000 })
    const human = await runtime.pickAsHuman(tabId, LOCAL_DEVICE, user)
    expect(human).toMatchObject({ forAgent: true, element: { selector: element.selector } })
    expect(await asked).toMatchObject({ status: 'picked', element: { selector: element.selector } })
    const tab = runtime.list(user)[0]!
    expect(tab.pickRequest).toBeUndefined()
    expect(tab.controller).toBe('agent')
    runtime.closeAll()
  })

  it('tells the agent when the person declines, and forgets a request the agent cancels', async () => {
    const { runtime } = setup([{ status: 'picking' }])
    const opened = await runtime.open(run, 'https://a.test/')
    const tabId = opened.tab.id
    const asked = bridge(runtime, { kind: 'pick', tabId, prompt: 'a card', waitMs: 20_000 })
    await vi.waitFor(() => expect(runtime.list(user)[0]!.pickRequest).toBe('a card'))
    runtime.declinePick(tabId, user)
    expect(await asked).toEqual({ status: 'declined' })

    await bridge(runtime, { kind: 'pick', tabId, prompt: 'a card', waitMs: 0 })
    await bridge(runtime, { kind: 'pick-cancel', tabId })
    expect(runtime.list(user)[0]!.pickRequest).toBeUndefined()
    runtime.closeAll()
  })

  it('ends the request with the run that asked', async () => {
    const { runtime } = setup([{ status: 'picking' }])
    const opened = await runtime.open(run, 'https://a.test/')
    const asked = bridge(runtime, { kind: 'pick', tabId: opened.tab.id, prompt: 'x', waitMs: 20_000 })
    await vi.waitFor(() => expect(runtime.list(user)[0]!.pickRequest).toBe('x'))
    runtime.endRun(run)
    expect(await asked).toEqual({ status: 'cancelled' })
    runtime.closeAll()
  })
})
