import type { ReactElement } from 'react'
import { expect, it } from 'vitest'
import { ChatStatus } from '../src/chat/ChatMotion'
import { WorkingText } from '../src/views/agent/components/WorkingText'

type Node = ReactElement<{
  children: [ReactElement<{ children: ReactElement<{ children: [unknown, ReactElement] }> }>]
}>
/** The element that pulses under the line: the status slot, its entrance, then the working label after its icon. */
const pulsing = (props: Parameters<typeof ChatStatus>[0]) =>
  (ChatStatus(props) as Node).props.children[0].props.children.props.children[1]

it('keeps one pulse on the bottom line as its words change and its timer starts', () => {
  const lines = [
    { label: 'Working' },
    { label: 'Thinking' },
    { label: 'Working', since: 1, timed: (elapsed: string) => elapsed },
    { label: 'Read a.ts', icon: 'icon' },
    { label: '', since: 1, timed: (elapsed: string) => elapsed },
  ]
  // The same element in the same place every time, which React keeps mounted: its animation carries on.
  for (const line of lines.map(pulsing)) expect([line.type, line.key]).toEqual([WorkingText, null])
})
