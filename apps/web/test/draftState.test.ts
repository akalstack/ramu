import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement, memo, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { AgentEvent } from '@ramu/shared/types'
import { createDraftState, useDraftSelector, type DraftState } from '../src/composer/draftState'
import { DraftComposer, DraftPersistence, type DrawnDraft } from '../src/composer/DraftComposer'
import { useDeferredRequests } from '../src/views/agent/hooks/useDeferredRequests'

const box = vi.hoisted(() => ({ renders: 0 }))
// The real box needs the whole workspace; this one draws the text it is given and counts its redraws.
vi.mock('../src/composer/Composer', async () => {
  const { createElement } = await import('react')
  return {
    Composer: ({ value }: { value: string }) => {
      box.renders++
      return createElement('textarea', { value, readOnly: true })
    },
  }
})
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/workspace/workspaceCheckpoint', () => ({ registerWorkspaceCheckpoint: () => () => {} }))

// Just enough of a document for React DOM to mount elements and text into.
class FakeNode {
  nodeType: number
  nodeName: string
  childNodes: FakeNode[] = []
  parentNode: FakeNode | null = null
  ownerDocument: FakeDocument
  attributes: Record<string, string> = {}
  style: Record<string, string> = {}
  data = ''
  constructor(nodeType: number, nodeName: string, ownerDocument: FakeDocument) {
    this.nodeType = nodeType
    this.nodeName = nodeName.toUpperCase()
    this.ownerDocument = ownerDocument
  }
  get tagName() {
    return this.nodeName
  }
  get namespaceURI() {
    return 'http://www.w3.org/1999/xhtml'
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null
  }
  get textContent(): string {
    return this.nodeType === 3 ? this.data : this.childNodes.map((child) => child.textContent).join('')
  }
  set textContent(value: string) {
    if (this.nodeType === 3) this.data = value
    else this.childNodes = value ? [Object.assign(new FakeNode(3, '#text', this.ownerDocument), { data: value })] : []
  }
  set nodeValue(value: string) {
    this.data = value
  }
  appendChild(child: FakeNode) {
    this.removeChild(child)
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  insertBefore(child: FakeNode, before: FakeNode | null) {
    this.removeChild(child)
    child.parentNode = this
    const at = before ? this.childNodes.indexOf(before) : -1
    if (at < 0) this.childNodes.push(child)
    else this.childNodes.splice(at, 0, child)
    return child
  }
  removeChild(child: FakeNode) {
    const at = this.childNodes.indexOf(child)
    if (at >= 0) this.childNodes.splice(at, 1)
    child.parentNode = null
    return child
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = String(value)
  }
  removeAttribute(name: string) {
    delete this.attributes[name]
  }
  addEventListener() {}
  removeEventListener() {}
}
class FakeDocument extends FakeNode {
  activeElement = null
  body = null
  defaultView = {
    document: this,
    HTMLIFrameElement: class {},
    event: undefined,
    addEventListener() {},
    removeEventListener() {},
  }
  constructor() {
    super(9, '#document', undefined as unknown as FakeDocument)
    this.ownerDocument = this
  }
  createElement(name: string) {
    return new FakeNode(1, name, this)
  }
  createTextNode(text: string) {
    return Object.assign(new FakeNode(3, '#text', this), { data: text })
  }
}

const storage = new Map<string, string>()
let root: Root | null = null
let container: FakeNode
beforeEach(() => {
  vi.useFakeTimers()
  storage.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size
    },
  })
  const document = new FakeDocument()
  vi.stubGlobal('window', document.defaultView)
  container = document.createElement('div')
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const savedText = () => {
  const raw = storage.get('host:local:ramu.draft.chat:thread')
  return raw ? (JSON.parse(raw) as { text: string }).text : null
}

it('notifies readers of a change, reads the current text and applies updates to it', () => {
  const draft = createDraftState('a')
  const heard = vi.fn()
  const stop = draft.subscribe(heard)
  draft.set((current) => `${current}b`)
  expect(draft.get()).toBe('ab')
  draft.set('ab')
  expect(heard).toHaveBeenCalledTimes(1)
  stop()
  draft.set('')
  expect(heard).toHaveBeenCalledTimes(1)
  expect(draft.get()).toBe('')
})

/**
 * Shaped as the thread view is: the view holds the draft, saves it, defers new request cards and reads whether a
 * command is typed, while a list of turns and the message box sit beneath it.
 */
function harness(compactOffered = false) {
  box.renders = 0
  const renders = {
    thread: 0,
    list: 0,
    get box() {
      return box.renders
    },
  }
  const handles: { draft?: DraftState; drawn?: { current: DrawnDraft | null }; shown?: AgentEvent[] } = {}
  const List = memo(function List({ events }: { events: AgentEvent[] }) {
    renders.list++
    return createElement('ul', null, events.length)
  })
  function Thread({ events }: { events: AgentEvent[] }) {
    renders.thread++
    const [draft] = useState(() => createDraftState(''))
    const drawn = useRef<DrawnDraft>(null)
    const shown = useDeferredRequests(events, draft.subscribe)
    const command = useDraftSelector(draft, (text) => compactOffered && text.trim().startsWith('/'))
    Object.assign(handles, { draft, drawn, shown })
    return createElement(
      'div',
      { 'data-command': command },
      createElement(DraftPersistence, { draft, storageKey: 'chat:thread', host: 'local', drawn }),
      createElement(List, { events: shown }),
      createElement(DraftComposer, { draft, placeholder: '', submitLabel: 'Send', onSubmit: () => {} }),
    )
  }
  return { renders, handles, element: (events: AgentEvent[]) => createElement(Thread, { events }) }
}

const question = (requestId: string) =>
  ({ kind: 'question', requestId, questions: [], responseMode: 'tool' }) as unknown as AgentEvent

it('redraws only the message box as the person types, and still saves and hands over the text', () => {
  const { renders, handles, element } = harness()
  act(() => {
    root = createRoot(container as unknown as Element)
    root.render(element([question('q1')]))
  })
  expect(renders).toEqual({ thread: 1, list: 1, box: 1 })
  for (const text of ['h', 'he', 'hel', 'hello']) act(() => handles.draft!.set(text))
  expect(renders).toEqual({ thread: 1, list: 1, box: 5 })
  expect(container.textContent).toBe('1')
  expect(handles.drawn!.current!.text).toBe('hello')
  expect(savedText()).toBeNull()
  act(() => vi.advanceTimersByTime(300))
  expect(savedText()).toBe('hello')
  // Send takes the drawn text and clears exactly that copy from storage.
  const { text, consume } = handles.drawn!.current!
  expect(text).toBe('hello')
  expect(consume()).toEqual({ unchanged: true, persisted: true })
  expect(savedText()).toBeNull()
  act(() => handles.draft!.set(''))
  expect(renders.thread).toBe(1)
})

it('redraws the view only when a typed command changes whether Compact is offered', () => {
  const { renders, handles, element } = harness(true)
  act(() => {
    root = createRoot(container as unknown as Element)
    root.render(element([]))
  })
  act(() => handles.draft!.set('/'))
  act(() => handles.draft!.set('/comp'))
  act(() => handles.draft!.set('/compact'))
  expect(renders.thread).toBe(2)
  expect(container.childNodes[0]!.attributes['data-command']).toBe('true')
})

it('holds a new request card back until typing has paused for a second', () => {
  const { renders, handles, element } = harness()
  act(() => {
    root = createRoot(container as unknown as Element)
    root.render(element([question('q1')]))
  })
  act(() => handles.draft!.set('typing'))
  act(() => root!.render(element([question('q1'), question('q2')])))
  expect(container.textContent).toBe('1')
  act(() => vi.advanceTimersByTime(600))
  act(() => handles.draft!.set('typing more'))
  act(() => vi.advanceTimersByTime(600))
  expect(container.textContent).toBe('1')
  act(() => vi.advanceTimersByTime(400))
  expect(container.textContent).toBe('2')
  // With nothing waiting, typing on redraws only the box.
  const before = renders.thread
  act(() => handles.draft!.set('typing more still'))
  act(() => vi.advanceTimersByTime(2000))
  expect(renders.thread).toBe(before)
})
