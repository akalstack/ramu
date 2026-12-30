import { useState } from 'react'
import {
  sharedToolChoice,
  toolsOff,
  toolsOffText,
  type McpConnectorManagement,
  type McpServerChoice,
} from '@ramu/shared/mcp'
import { notify } from '@/components/app-toaster'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { TOAST_MS } from '../chat/notificationCenter'
import { notifyError } from '../chat/Notifications'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'

/**
 * One choice for every tool that is on, of one server or of all: by the thread's access mode, or always allowed. Where
 * tools differ neither is chosen, and picking one replaces them all, with Undo. Tools turned off stay off.
 */
export function ToolsChoice({
  entries,
  every = false,
  disabled,
  onChanged,
}: {
  entries: McpConnectorManagement['connections']
  /** All servers of the host rather than the ones given: always allowing them asks once. */
  every?: boolean
  disabled: boolean
  onChanged: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const shared = sharedToolChoice(entries.flatMap((entry) => entry.granted ?? []))
  if (!shared) return null
  const off = toolsOffText(toolsOff(entries), t)
  const set = async (choice: McpServerChoice) => {
    setBusy(true)
    try {
      const before = await invoke(
        'mcpConnectors.setApprovals',
        every ? null : entries.map((entry) => entry.connection.id),
        choice,
      )
      onChanged()
      notify.add({
        timeout: TOAST_MS.info,
        title: choice === 'allow' ? t('Tools always allowed') : t('Tools follow the access mode'),
        actionProps: {
          children: t('Undo'),
          onClick: () =>
            void invoke('mcpConnectors.restoreApprovals', before).then(onChanged, (reason: unknown) =>
              notifyError(errorText(reason), t('Undo')),
            ),
        },
      })
    } catch (reason) {
      notifyError(errorText(reason))
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }
  return (
    <div className="flex flex-col gap-1 py-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-0 flex-1 text-control text-foreground">
          {t('All tools')}
          {shared === 'mixed' && <span className="text-caption text-(--text-3)"> · {t('Mixed')}</span>}
        </span>
        <SegmentedControl
          size="sm"
          aria-label={t('All tools')}
          disabled={disabled || busy}
          value={shared === 'mixed' ? [] : [shared]}
          onValueChange={(values) => {
            const choice = values[0] as McpServerChoice | undefined
            if (!choice) return
            if (every && choice === 'allow') setAsking(true)
            else void set(choice)
          }}
        >
          <SegmentedItem value="ask">{t('Follow access mode')}</SegmentedItem>
          <SegmentedItem value="allow">{t('Always allow')}</SegmentedItem>
        </SegmentedControl>
      </div>
      {off && <span className="text-caption text-(--text-3)">{off}</span>}
      {asking && (
        <Dialog
          title={t('Always allow the tools of every server?')}
          confirmLabel={t('Always allow')}
          busy={busy}
          leavable
          onCancel={() => setAsking(false)}
          onConfirm={() => void set('allow')}
        >
          <p className="m-0 text-control">
            {t('They run without asking in every access mode, tools that change or delete things included.')}
            {off && ` ${off}`}
          </p>
        </Dialog>
      )}
    </div>
  )
}
