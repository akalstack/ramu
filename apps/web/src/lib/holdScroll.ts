import { useEffect } from 'react'

/** Open menu and picker lists, whose rows scroll themselves. */
const POPUP_LISTS = '[data-slot="select-content"], [data-slot="dropdown-menu-content"], [data-slot="popover-content"]'

/**
 * While a menu or picker is open the view behind it holds still, as a native menu does. Its own lock covers only the
 * page, so a scrolling pane under it (a settings dialog) moved beneath the open list.
 */
export function useHoldScroll(open: boolean) {
  useEffect(() => {
    if (!open) return
    const hold = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(POPUP_LISTS)) return
      event.preventDefault()
    }
    const options = { capture: true, passive: false } as const
    window.addEventListener('wheel', hold, options)
    window.addEventListener('touchmove', hold, options)
    return () => {
      window.removeEventListener('wheel', hold, options)
      window.removeEventListener('touchmove', hold, options)
    }
  }, [open])
}
