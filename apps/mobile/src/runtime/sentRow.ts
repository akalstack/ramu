/**
 * The row a message on its way became once it left the phone: the steer waiting for the running turn, else the host's
 * copy in the thread. `taken` rows already stand for another message. The steer is looked for first, so a message
 * steered with the same words as an earlier one is not mistaken for it.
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
