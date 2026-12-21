import { useEffect, useMemo, useState } from 'react'
import { Globe } from '../icons'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { useSay } from '../i18n'
import { useLatestStore, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { deviceToolKey } from '../runtime/threadActivity'
import { notePresented, usePagePresented } from '../runtime/browserPresented'
import type { RowChip } from './ActivityPill'

/** This thread's browser tabs, metadata only. One reader feeds the activity pill and the viewer. */
export function useThreadBrowserTabs(chat: Chat | undefined) {
  // Only what it shows redraws; the store itself is read when asking.
  const io = useLatestStore()
  const host = chat?.computerId ?? ''
  const task = chat?.taskId
  const online = useStoreValue((store) => !!host && store.isOnline(host))
  // The agent's own browser calls also say when a desktop's browser changed, which only that desktop announces.
  const items = chat?.items
  const deviceTools = useMemo(() => (items ? deviceToolKey(items) : ''), [items])
  const viewOnly = useStoreValue(
    (store) => store.computers?.find((computer) => computer.id === host)?.access === 'viewer',
  )
  const [tabs, setTabs] = useState<BrowserTabInfo[]>([])
  const [viewable, setViewable] = useState(false)
  useEffect(() => {
    if (viewOnly || !task || !online) return
    let active = true
    const load = async () => {
      try {
        const status = await io()
          .invoke(host, 'hostBrowser.status')
          .catch(() => null)
        const live = !!status?.viewable
        const listed = live
          ? await io().invoke(host, 'hostBrowser.list', task)
          : (await io().invoke(host, 'browser.activity', task)).tabs
        if (!active) return
        setViewable(live)
        setTabs(listed)
      } catch {
        // Metadata only: keep the last known tabs rather than flashing them away on a missed read.
      }
    }
    void load()
    const off = io().subscribe(host, (...[channel, payload]) => {
      if ((channel === 'browser:present' || channel === 'hostBrowser:present') && payload.threadId === task)
        notePresented(host, task)
      if (
        [
          'browser:changed',
          'hostBrowser:changed',
          'browser:present',
          'hostBrowser:present',
          'background:connection',
        ].includes(channel)
      )
        void load()
    })
    // No poll: the host pushes every change, and a reconnect re-runs this effect (it depends on online).
    return () => {
      active = false
      off()
    }
  }, [io, host, task, online, viewOnly, deviceTools])
  return { tabs: viewOnly || !task ? [] : tabs, viewable: viewable && !viewOnly }
}

/**
 * The thread's browser above the message box while it has tabs, opening the live view in one tap. When the agent asked
 * the person to look at a page, it needs them until the browser viewer shows, as the desktop's chip does.
 */
export function useBrowserChip(chat: Chat, tabs: BrowserTabInfo[], onOpen: () => void): RowChip | null {
  const say = useSay()
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const ready = usePagePresented(chat.computerId, chat.taskId, chat.items)
  const tab = tabs[0]
  if (!chat.taskId || !tab) return null
  const agent = tabs.some((entry) => entry.controller === 'agent' && !entry.paused)
  const page = tab.title || tab.url
  return {
    key: 'browser',
    place: 'browser',
    needsYou: online && ready,
    icon: Globe,
    label: say('Browser'),
    count: tabs.length,
    state: !online ? undefined : ready ? 'needs-you' : agent ? 'live' : undefined,
    accessibilityLabel: `${ready ? say('Browser: page ready for you') : say('Open browser')}, ${page}`,
    detail: page,
    tone: !online ? 'off' : 'quiet',
    emphasis: agent || ready,
    onPress: onOpen,
  }
}
