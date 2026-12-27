import { useEffect, type RefObject } from 'react'
import { typing } from './typing'

/** `/` searches from anywhere on a list's page while it is on screen and the person is not typing. */
export function useSlashSearch(page: RefObject<HTMLElement | null>, search: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const field = search.current?.querySelector('input')
      if (!field || !page.current?.isConnected || !page.current.checkVisibility() || typing(event.target)) return
      event.preventDefault()
      field.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, search])
}
