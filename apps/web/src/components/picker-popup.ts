/** A searchable list as wide as its longest row, at least as wide as what opened it, and never past the window. */
export const PICKER_POPUP_CLASS = 'w-max min-w-[max(var(--anchor-width),16rem)] max-w-[calc(100vw-16px)]'

/** Keeps a content-sized popup from narrowing under the pointer while typing filters its rows. */
export function holdPopupWidth(popup: HTMLElement | null) {
  if (!popup) return
  const observer = new ResizeObserver(() => {
    popup.style.minWidth = `min(${popup.offsetWidth}px, calc(100vw - 16px))`
  })
  observer.observe(popup)
  return () => observer.disconnect()
}
