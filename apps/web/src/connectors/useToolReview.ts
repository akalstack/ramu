import { useCallback, useEffect, useState } from 'react'
import { useHostSelection } from '../workspace/HostSelection'
import { openToolSettings, type ToolSettingsSection } from './openToolSettings'

/**
 * Opens a Customize section of one host. Customize shows the host on screen, so with another one showing, the section
 * waits until the asked host is.
 */
export function useToolReview() {
  const { activeHost, select } = useHostSelection()
  const [wanted, setWanted] = useState<{ host: string; section: ToolSettingsSection } | null>(null)
  useEffect(() => {
    if (!wanted || wanted.host !== activeHost) return
    setWanted(null)
    openToolSettings(wanted.section)
  }, [wanted, activeHost])
  return useCallback(
    (host: string, section: ToolSettingsSection) => {
      setWanted({ host, section })
      select(host, { kind: 'host' })
    },
    [select],
  )
}
