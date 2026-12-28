import { useEffect, useRef } from 'react'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { t } from '../i18n'
import { useComputers } from '../workspace/computers'
import { downloadSteps, downloadText, takeStep } from './HostDownloadBar'
import { shownInTab, useHostDownloads } from './hostDownloads'

/** One notice for each download whose file is not open in a tab, which shows it itself. */
export function HostDownloadNotices() {
  const downloads = useHostDownloads()
  const computers = useComputers()?.computers
  const notices = useRef(new Map<string, { toast: string; said: string }>())
  // Ended ones already said, or already ended when this window opened.
  const over = useRef<Set<string> | null>(null)
  useEffect(() => {
    const ended = downloads.filter((item) => item.state === 'done').map((item) => item.id)
    over.current ??= new Set(ended)
    for (const [id, { toast }] of notices.current)
      if (!downloads.some((item) => item.id === id && !shownInTab(item))) {
        notify.close(toast)
        notices.current.delete(id)
      }
    for (const item of downloads) {
      const held = notices.current.get(item.id)
      if (shownInTab(item)) {
        if (item.state === 'done') over.current.add(item.id)
        continue
      }
      if (over.current.has(item.id)) continue
      const text = downloadText(item, computers?.find((entry) => entry.id === item.hostId)?.name ?? t('this host'))
      if (held?.said === text) continue
      const [first, second] = downloadSteps(item)
      const moving = item.state === 'running' || item.state === 'waiting'
      const shown = {
        type: item.state === 'done' ? 'success' : item.state === 'failed' ? 'error' : 'loading',
        title: item.state === 'done' ? text : item.name,
        description: item.state === 'done' ? undefined : text,
        timeout: item.state === 'done' ? TOAST_MS.success : 0,
        actionProps: { children: first!.label, onClick: () => takeStep(item, first!) },
        data: {
          ...(second ? { secondary: { label: second.label, onClick: () => takeStep(item, second) } } : {}),
          ...(moving ? { progress: item.size ? item.received / item.size : 0 } : {}),
        },
      }
      if (item.state === 'done') {
        // A new notice: the one that showed progress may have been closed by the person.
        if (held) notify.close(held.toast)
        notify.add(shown)
        over.current.add(item.id)
        notices.current.delete(item.id)
      } else {
        if (held) notify.update(held.toast, shown)
        notices.current.set(item.id, { toast: held?.toast ?? notify.add(shown), said: text })
      }
    }
  }, [downloads, computers])
  return null
}
