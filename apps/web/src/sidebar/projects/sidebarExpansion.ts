import { ownHostId } from '../../hosts'
import { useWorkspace, useWorkspaceOf } from '../../workspace/workspace'
import { sharedSectionKeys } from './threadLists'

/**
 * A section that means the same thing whichever host is on screen (Done, Needs you): one open state in the window's own
 * store. Toggling it clears the keys that closed it under a host's namespace, leaving the shared key as the only record.
 */
export function useSharedSidebarSection(key: string) {
  const active = useWorkspace()
  const chrome = useWorkspaceOf(ownHostId()) ?? active
  const closedBy = sharedSectionKeys(chrome.ui.collapsed ?? [], key)
  return {
    open: closedBy.length === 0,
    setOpen: (open: boolean) => {
      for (const entry of closedBy) if (entry !== key) chrome.setExpanded(entry, true)
      chrome.setExpanded(key, open)
    },
  }
}
