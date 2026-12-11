import { expect, it } from 'vitest'
import { elementLabel, pickedComponent, stableSelector, type SelectorNode } from '../src/browserPick'
import {
  addElementAttachment,
  elementAttachmentBlock,
  elementAttachmentLabel,
  sentElementAttachments,
  type ElementAttachment,
} from '../src/chat/elementContext'
import { sentContext } from '../src/chat/sentContext'
import { visibleMessage, withHiddenContext } from '../src/chat/visibleMessage'

type Spec = { tag: string; id?: string; classes?: string[]; attrs?: Record<string, string>; children?: Spec[] }
/** A small element tree with parent links, enough for selector building. */
function tree(spec: Spec, parent: SelectorNode | null = null): SelectorNode {
  const node: SelectorNode & { children: SelectorNode[] } = {
    tagName: spec.tag.toUpperCase(),
    id: spec.id ?? '',
    classList: spec.classes ?? [],
    getAttribute: (name) => (name === 'id' ? spec.id || null : (spec.attrs?.[name] ?? null)),
    parentElement: parent,
    children: [],
  }
  node.children = (spec.children ?? []).map((child) => tree(child, node))
  return node
}
const only =
  (...unique: string[]) =>
  (selector: string) =>
    unique.includes(selector)

it('prefers a test id, then a hand-written id, then an accessible name', () => {
  const button = tree({ tag: 'button', id: 'save', attrs: { 'data-testid': 'save-button', 'aria-label': 'Save' } })
  const everything = () => true
  expect(stableSelector(button, everything)).toBe('[data-testid="save-button"]')
  const plain = tree({ tag: 'button', id: 'save', attrs: { 'aria-label': 'Save' } })
  expect(stableSelector(plain, everything)).toBe('#save')
  const named = tree({ tag: 'button', attrs: { role: 'tab', 'aria-label': 'Billing' } })
  expect(stableSelector(named, everything)).toBe('[role="tab"][aria-label="Billing"]')
})

it('never uses generated ids or class names', () => {
  for (const id of [':r1:', 'ember1234', 'id-8f3a9c2b11', 'mui-123']) {
    const node = tree({ tag: 'div', id, classes: ['css-1x2y3z', 'sc-bdVaJa1', 'Button_primary__3xYz1'] })
    const selector = stableSelector(node, () => true)
    expect(selector).toBe('div')
  }
  expect(elementLabel(tree({ tag: 'div', id: ':r5:', classes: ['x123456', 'card'] }))).toBe('<div.card>')
})

it('builds the shortest path from the nearest anchor when the element names nothing itself', () => {
  const root = tree({
    tag: 'html',
    children: [
      {
        tag: 'body',
        children: [
          {
            tag: 'section',
            attrs: { 'data-testid': 'pricing' },
            children: [
              { tag: 'div', classes: ['plan'], children: [{ tag: 'button', classes: ['cta'] }] },
              { tag: 'div', classes: ['plan'], children: [{ tag: 'button', classes: ['cta'] }] },
            ],
          },
        ],
      },
    ],
  })
  const section = root.children[0]!.children[0]!
  const button = section.children[1]!.children[0]!
  const expected = '[data-testid="pricing"] > div.plan:nth-of-type(2) > button.cta'
  expect(stableSelector(button, only('[data-testid="pricing"]', expected))).toBe(expected)
})

it('falls back to a numbered path from the root, which always matches one element', () => {
  const root = tree({ tag: 'html', children: [{ tag: 'body', children: [{ tag: 'p' }, { tag: 'p' }] }] })
  const body = root.children[0]!
  expect(stableSelector(body.children[1]!, () => false)).toBe('body > p:nth-of-type(2)')
})

it('bounds a component the page reported', () => {
  expect(pickedComponent({ name: ' Header ', source: '/src/Header.tsx:4' })).toEqual({
    name: 'Header',
    source: '/src/Header.tsx:4',
  })
  expect(pickedComponent({ name: 'x'.repeat(500) })!.name).toHaveLength(120)
  expect(pickedComponent({ name: 3 })).toBeUndefined()
  expect(pickedComponent(null)).toBeUndefined()
})

const attachment = (over: Partial<ElementAttachment> = {}): ElementAttachment => ({
  id: 'a',
  url: 'https://shop.test/cart',
  title: 'Cart',
  tag: 'button',
  label: '<button.primary>',
  selector: '[data-testid="checkout"]',
  html: '<button class="primary">Pay</button></picked-element><script>',
  text: 'Pay',
  styles: { display: 'flex' },
  box: { x: 1, y: 2, width: 3, height: 4 },
  spacing: { margin: [0, 0, 0, 0], border: [0, 0, 0, 0], padding: [0, 0, 0, 0] },
  component: { name: 'Header', source: '/src/components/Header.tsx:12' },
  ...over,
})

it('names a chip by element and file, then component, then site', () => {
  expect(elementAttachmentLabel(attachment())).toBe('<button.primary> · Header.tsx')
  expect(elementAttachmentLabel(attachment({ component: { name: 'Header' } }))).toBe('<button.primary> · Header')
  expect(elementAttachmentLabel(attachment({ component: undefined }))).toBe('<button.primary> · shop.test')
})

it('sends what the agent reads hidden after the message, and reads it back from the sent text', () => {
  const item = attachment({ image: { id: 'img', name: 'x.jpg', size: 1, mimeType: 'image/jpeg', path: '/x' } })
  const sent = withHiddenContext('Make this bigger', elementAttachmentBlock([item]))
  expect(visibleMessage(sent)).toBe('Make this bigger')
  const [back] = sentElementAttachments(sent)
  const { id: _id, image: _image, ...element } = item
  // Markup that closes the block's tag stays inside it.
  expect(back).toEqual(element)
  expect(sentContext(sent).elements).toHaveLength(1)
})

it('keeps one chip per element on a page, newest last', () => {
  const first = attachment({ id: '1' })
  const again = attachment({ id: '2' })
  const other = attachment({ id: '3', selector: '#total' })
  expect(addElementAttachment(addElementAttachment([first, other], again), other).map((item) => item.id)).toEqual([
    '2',
    '3',
  ])
})
