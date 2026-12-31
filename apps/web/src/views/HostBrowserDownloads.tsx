import { useEffect, useState } from 'react'
import type { BrowserDownloadInfo } from '@ramu/shared/browserBridge'
import { BrowserDownloadsPopover, type DownloadsPlace } from './BrowserDownloadsPopover'
import { downloadWaits } from '../lib/browserBar'
import { useHost } from '../workspace/HostProvider'
import { CONTROL_FIRST } from '@ramu/shared/control/status'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { t } from '../i18n'
import { errorText } from '../lib/errors'

/** How often a closed list is read, only to keep the button of a running download in a narrow bar. */
const CLOSED_READ_MS = 5_000

export function HostBrowserDownloads({
  taskId,
  tabId,
  own,
  held,
  canAccess,
  visible,
  place,
  onWaits,
}: {
  taskId: string
  tabId?: string
  own: boolean
  /** The agent or another device has the page. */
  held?: boolean
  canAccess: () => boolean
  /** The pane is on screen. */
  visible: boolean
  place: DownloadsPlace
  /** Whether one runs or waits to be saved. */
  onWaits: (waits: boolean) => void
}) {
  const host = useHost()
  const permitted = canAccess()
  const { open, onOpenChange } = place
  const [entries, setEntries] = useState<BrowserDownloadInfo[]>([])
  const [paths, setPaths] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    // Behind the ⋯ menu nothing else would show that one runs, so a page on screen is asked now and then.
    if (!(open || (visible && tabId)) || !canAccess()) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const refresh = async () => {
      if (!canAccess()) return
      try {
        const entries = await host.invoke('hostBrowser.downloads', taskId)
        if (active && canAccess()) setEntries(entries)
      } catch (error) {
        if (active && open) setMessage(t(errorText(error)))
      } finally {
        if (active && canAccess()) timer = setTimeout(() => void refresh(), open ? 1000 : CLOSED_READ_MS)
      }
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [host, taskId, tabId, visible, open, canAccess, permitted])
  const waits = downloadWaits(entries)
  useEffect(() => onWaits(waits), [waits, onWaits])
  const act = async (work: () => Promise<unknown>, success = '') => {
    if (!canAccess()) return
    setBusy(true)
    setMessage('')
    try {
      await work()
      setMessage(success)
    } catch (error) {
      setMessage(t(errorText(error)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <BrowserDownloadsPopover
      menu={place.menu}
      open={open && permitted}
      onOpenChange={(next) => {
        if (!next || canAccess()) onOpenChange(next)
      }}
    >
      <p className="text-muted-foreground">
        {t(
          'Downloads stay on the execution host. Save to a new file path in the workspace. Existing files are never overwritten.',
        )}
      </p>
      <Button
        size="sm"
        variant="secondary"
        disabled={!own || !tabId || busy}
        onClick={() =>
          tabId &&
          void act(
            () => host.invoke('hostBrowser.allowDownload', taskId, tabId),
            t('Next download allowed for 60 seconds.'),
          )
        }
      >
        {t('Allow next download')}
      </Button>
      {held && <p className="text-muted-foreground">{t(CONTROL_FIRST.download)}</p>}
      {entries.map((entry) => (
        <div key={entry.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate" title={entry.name}>
            {entry.name} · {t(entry.state)} · {Math.ceil(entry.received / 1024)} KiB
          </span>
          {entry.state === 'completed' && (
            <>
              <Input
                aria-label={t('Save to workspace path')}
                value={paths[entry.id] ?? entry.name}
                maxLength={4000}
                onChange={(event) => setPaths((paths) => ({ ...paths, [entry.id]: event.target.value }))}
              />
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => host.invoke('hostBrowser.saveDownload', taskId, entry.id, paths[entry.id] ?? entry.name),
                    t('Saved to the thread workspace.'),
                  )
                }
              >
                {t('Save')}
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void act(() => host.invoke('hostBrowser.cancelDownload', taskId, entry.id))}
          >
            {entry.state === 'progressing' ? t('Cancel') : t('Remove')}
          </Button>
        </div>
      ))}
      {message && <p role="status">{message}</p>}
    </BrowserDownloadsPopover>
  )
}
