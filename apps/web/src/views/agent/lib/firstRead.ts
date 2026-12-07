/**
 * Where a chat's failed first read is told. A host that is away is not a failure of the chat: the pane says the host is
 * away and the chat reads again on reconnect. Rows already on screen stay and a notice says the read failed; with none,
 * the pane itself says so, with Retry, instead of staying empty behind a notice that goes.
 */
export function failedFirstRead({ away, held }: { away: boolean; held: boolean }): 'wait' | 'notice' | 'pane' {
  if (away) return 'wait'
  return held ? 'notice' : 'pane'
}
