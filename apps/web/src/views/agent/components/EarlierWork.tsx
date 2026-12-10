import { useRef, useState } from 'react'
import { ChevronRight, ListTree } from '@/icons'
import type { EarlierWork as Marker } from '@ramu/shared/chat/earlierWork'
import type { AgentEvent } from '@ramu/shared/types'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { Button } from '@/components/desktop-button'
import { useHost } from '../../../workspace/HostProvider'
import { t, useLanguage } from '../../../i18n'
import { matchedApprovalsOf, toBlocks } from '../lib/blocks'
import { toolResultsOf } from '../lib/derive'
import { CARET_CLASS, DISCLOSURE_ROW_CLASS, TOOL_DISCLOSURE_PANEL_CLASS, TOOL_ICON_CLASS } from '../styles'
import { ThinkingRow } from './ThinkingRow'
import { ToolGroup } from './ToolGroup'

/**
 * Work from earlier in a long thread, read from the host when it is opened. Its steps show one under another, so
 * opening it once is enough, and they are let go with the row.
 */
export function EarlierWork({
  event: { from, to, steps },
  sessionId,
  taskId,
  cwd,
}: {
  event: Marker
  sessionId: string
  taskId?: string
  cwd: string
}) {
  useLanguage()
  const { invoke } = useHost()
  const [open, setOpen] = useState(false)
  const [work, setWork] = useState<AgentEvent[] | 'failed' | null>(null)
  const reading = useRef(false)
  const read = async () => {
    if (reading.current) return
    reading.current = true
    setWork(null)
    try {
      setWork((await invoke('agent.work', sessionId, from, to)).map((row) => row.event))
    } catch {
      setWork('failed')
    } finally {
      reading.current = false
    }
  }
  const results = Array.isArray(work) ? toolResultsOf(work) : null
  const approvals = Array.isArray(work) ? matchedApprovalsOf(work) : undefined
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next && !Array.isArray(work)) void read()
      }}
      className={`earlier-work ${DISCLOSURE_ROW_CLASS}`}
    >
      <CollapsibleTrigger render={<Button variant="ghost" className="w-full min-w-0" />}>
        <ListTree size={14} className={TOOL_ICON_CLASS} />
        <span className="truncate">
          {steps > 1 ? t('{0} earlier steps', { '0': steps }) : t(steps ? '1 earlier step' : 'Earlier thoughts')}
        </span>
        <ChevronRight size={12} className={CARET_CLASS} />
      </CollapsibleTrigger>
      {/* Steps not read from the host yet hold nothing Find could reach. */}
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={Array.isArray(work) ? work : null}>
        {results && Array.isArray(work) ? (
          toBlocks(work).map((block, index) =>
            block.kind === 'tools' ? (
              block.tools.map((tool) => (
                <ToolGroup
                  key={tool.toolUseId}
                  tools={[tool]}
                  results={results}
                  approvals={approvals}
                  cwd={cwd}
                  active={false}
                  taskId={taskId}
                  onForgetApproval={(requestId, scope) =>
                    invoke('agent.forgetPermission', sessionId, requestId, scope).then(() => undefined)
                  }
                />
              ))
            ) : block.event.kind === 'thinking' ? (
              <ThinkingRow key={`thinking:${index}`} text={block.event.text} event={block.event} />
            ) : null,
          )
        ) : (
          <div className="flex items-center gap-2 py-1 text-caption text-muted-foreground" role="status">
            {work === 'failed' ? t('These steps could not be loaded.') : t('Loading steps…')}
            {work === 'failed' && (
              <Button variant="link" size="xs" onClick={() => void read()}>
                {t('Try again')}
              </Button>
            )}
          </div>
        )}
      </FoldPanel>
    </Collapsible>
  )
}
