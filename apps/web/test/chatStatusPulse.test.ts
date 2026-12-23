import type { ReactElement } from 'react'
import { expect, it } from 'vitest'
import { ChatStatus } from '../src/chat/ChatMotion'
import { WorkingText } from '../src/views/agent/components/WorkingText'

type Node = ReactElement<{ children: Node }>
/** The element that pulses under the line: the status slot, its entrance, then the working label after its icon. */
const pulsing = (props: Parameters<typeof ChatStatus>[0]) => {
  const row = (ChatStatus(props) as Node).props.children.props.children as unknown as ReactElement<{
    children: [unknown, Node]
  }>
  return row.props.children[1]
}

it('keeps one pulse on the bottom line as its words change and its timer starts', () => {
  const lines = [
    { label: 'Working' },
    { label: 'Thinking' },
    { label: 'Working', since: 1 },
    { label: 'Read a.ts', icon: 'icon' },
    { label: '', goal: true },
  ]
  // The same element in the same place every time, which React keeps mounted: its animation carries on.
  for (const line of lines.map(pulsing)) expect([line.type, line.key]).toEqual([WorkingText, null])
})
