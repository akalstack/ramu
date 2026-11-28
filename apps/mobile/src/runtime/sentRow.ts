/**
 * The row a message on its way became once it left the phone: the steer waiting for the running turn, else the host's
 * copy in the thread. `taken` rows already stand for another message or were on screen before this one left. The steer
 * is looked for first, so a message steered with the same words as an earlier one is not mistaken for it.
 */
export function arrivedRow(
  shown: string,
  steering: readonly { id: string; text: string }[],
  rows: readonly { id: string; kind: string; text?: string }[],
  taken: (id: string) => boolean,
): string | undefined {
  const steer = steering.findLast((message) => message.text === shown && !taken(`steering:${message.id}`))
  if (steer) return `steering:${steer.id}`
  return rows.findLast((row) => row.kind === 'user' && row.text === shown && !taken(row.id))?.id
}

/**
 * Pairs the messages that left the phone (`sent`, oldest first) with the rows they became. The newest is paired first,
 * so two with the same words keep their order. One the host queued has no row yet, so it is kept in `waiting` until its
 * turn comes.
 */
export function handOver<T extends { id: string; text: string }>(
  sent: readonly T[],
  steering: readonly { id: string; text: string }[],
  queued: readonly string[],
  rows: readonly { id: string; kind: string; text?: string }[],
  taken: (id: string) => boolean,
): { arrived: Map<string, string>; waiting: T[] } {
  const arrived = new Map<string, string>()
  const waiting: T[] = []
  for (const message of [...sent].reverse()) {
    const row = arrivedRow(message.text, steering, rows, (id) => arrived.has(id) || taken(id))
    if (row) arrived.set(row, message.id)
    else if (queued.includes(message.text)) waiting.unshift(message)
  }
  return { arrived, waiting }
}
