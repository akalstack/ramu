/**
 * Whether a shortcut meant for "the conversation on screen" is this one's. A chat and the thread open beside it are both
 * on screen: the one with the keyboard answers, else the chat.
 */
export function conversationInUse(root: HTMLElement | null): boolean {
  if (!root?.checkVisibility()) return false
  const beside = !!root.closest('[data-beside]')
  const others = [...document.querySelectorAll<HTMLElement>('.agent-view')].filter(
    (view) => view !== root && view.checkVisibility(),
  )
  if (!others.length) return true
  return beside === !!document.activeElement?.closest('[data-beside]')
}
