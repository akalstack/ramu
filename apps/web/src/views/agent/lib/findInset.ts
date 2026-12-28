/**
 * Says where the open find bar of the conversation on screen ends, in `--chat-find-foot` on the chat, measured from its
 * top. What lies over the chat's top right corner (the thread summary) starts there instead of under the title bar, so
 * neither covers the other. Used as the bar's ref, and only while its conversation is shown: one kept open behind
 * another may still have its bar.
 */
export function findInset(bar: HTMLElement | null) {
  const chat = bar?.closest<HTMLElement>('.main-chat')
  if (!bar || !chat) return
  const measure = () => {
    // Offsets, not the box on screen, which moves while the bar or its pane arrives.
    let foot = bar.offsetHeight
    for (let part: Element | null = bar; part instanceof HTMLElement && part !== chat; part = part.offsetParent)
      foot += part.offsetTop
    chat.style.setProperty('--chat-find-foot', `${foot}px`)
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(bar)
  // A row that appears over the conversation moves the bar down without resizing it, and shortens what it is placed in.
  if (bar.offsetParent) observer.observe(bar.offsetParent)
  return () => {
    observer.disconnect()
    chat.style.removeProperty('--chat-find-foot')
  }
}
