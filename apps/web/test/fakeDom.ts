// A minimal document for react-dom/client, so a test can mount a tree, update it and count what React draws again.
// Vitest runs these tests in Node without a DOM; this holds only what React's renderer touches.
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { vi } from 'vitest'

type Style = Record<string, string> & {
  setProperty: (key: string, value: string) => void
  removeProperty: (key: string) => void
}

class FakeNode {
  childNodes: FakeNode[] = []
  parentNode: FakeNode | null = null
  nodeValue: string | null = null
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  readonly nodeName: string
  readonly style: Style
  private readonly attributes = new Map<string, string>()

  constructor(
    readonly nodeType: number,
    name: string,
    readonly ownerDocument: unknown,
  ) {
    this.nodeName = name.toUpperCase()
    const style = {} as Style
    style.setProperty = (key, value) => void (style[key] = value)
    style.removeProperty = (key) => void delete style[key]
    this.style = style
  }
  get tagName() {
    return this.nodeName
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null
  }
  get nextSibling(): FakeNode | null {
    const siblings = this.parentNode?.childNodes ?? []
    return siblings[siblings.indexOf(this) + 1] ?? null
  }
  appendChild(child: FakeNode) {
    child.parentNode?.removeChild(child)
    this.childNodes.push(child)
    child.parentNode = this
    return child
  }
  insertBefore(child: FakeNode, before: FakeNode | null) {
    if (!before) return this.appendChild(child)
    child.parentNode?.removeChild(child)
    this.childNodes.splice(this.childNodes.indexOf(before), 0, child)
    child.parentNode = this
    return child
  }
  removeChild(child: FakeNode) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1)
    child.parentNode = null
    return child
  }
  setAttribute(key: string, value: string) {
    this.attributes.set(key, String(value))
  }
  removeAttribute(key: string) {
    this.attributes.delete(key)
  }
  getAttribute(key: string) {
    return this.attributes.get(key) ?? null
  }
  hasAttribute(key: string) {
    return this.attributes.has(key)
  }
  addEventListener() {}
  removeEventListener() {}
  set textContent(value: string) {
    this.childNodes = []
    if (value) this.appendChild(Object.assign(new FakeNode(3, '#text', this.ownerDocument), { nodeValue: value }))
  }
  get textContent(): string {
    return this.nodeType === 3 ? (this.nodeValue ?? '') : this.childNodes.map((child) => child.textContent).join('')
  }
}

/** Mounts a root on a fake document; `render` and `update` run inside `act`, so effects have run when they return. */
export function mountFake() {
  const doc: Record<string, unknown> = { nodeType: 9, addEventListener() {}, removeEventListener() {} }
  doc.createElement = (name: string) => new FakeNode(1, name, doc)
  doc.createElementNS = (_namespace: string, name: string) => new FakeNode(1, name, doc)
  doc.createTextNode = (text: string) => Object.assign(new FakeNode(3, '#text', doc), { nodeValue: text })
  doc.documentElement = new FakeNode(1, 'html', doc)
  // Every node is one class, so a check that a node is an element or a button's element holds for each.
  const classes = { Node: FakeNode, Element: FakeNode, HTMLElement: FakeNode, HTMLIFrameElement: class {} }
  const win = Object.assign(new EventTarget(), { document: doc, ...classes })
  doc.defaultView = win
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  for (const [name, value] of Object.entries(classes)) vi.stubGlobal(name, value)
  const container = new FakeNode(1, 'div', doc)
  const root = createRoot(container as unknown as Element)
  return {
    render: (node: ReactNode) => act(() => root.render(node)),
    update: (change: () => void) => act(change),
    text: () => container.textContent,
    unmount: () => {
      act(() => root.unmount())
      vi.unstubAllGlobals()
    },
  }
}
