/**
 * Which turn a long thread's page starts at, as an index into `turns` (their names, oldest first): the latest `shown`
 * turns, and no later than `first`, the turn the page started at before. Newer turns only add to the page: one taken off
 * its top as a message is sent moves the text under the reader. A turn that is gone (the thread was rewound) holds nothing.
 */
export function turnPageStart(turns: readonly string[], shown: number, first: string | undefined): number {
  const start = Math.max(0, turns.length - shown)
  const held = start && first !== undefined ? turns.indexOf(first) : -1
  return held < 0 ? start : Math.min(start, held)
}
