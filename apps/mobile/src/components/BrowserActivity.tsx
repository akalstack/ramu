import { VIEW_ONLY_BROWSER_NOTICE } from '../runtime/viewerAccess'
import { useEffect, useState } from 'react'
import { Linking, ScrollView, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { canOpenBrowserLinkOnDevice } from '@ramu/shared/browserLinks'
import { browserViewerProblem } from '@ramu/shared/browserViewerProblem'
import { controlHolder, controlRowText, turnOpen } from '@ramu/shared/control/status'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type { Chat } from '../runtime/types'
import { useLatestStore, useStoreFields } from '../runtime/store'
import { seenPresented, usePagePresented } from '../runtime/browserPresented'
import { font, space } from '../theme'
import { Button, T } from './ui'
import { BrowserViewer } from './BrowserViewer'
import { ViewerHeader, ViewerScreen } from './ViewerChrome'
import { OfflineNote } from './HostUnreachable'

const control = (tab: BrowserTabInfo, chat: Chat) => controlRowText(controlHolder(tab), 'page', turnOpen(chat.status))

/** Observes the host's metadata. Opening a website here never transfers its sign-in or local address to the phone. */
export function BrowserActivity({
  chat,
  open,
  onClose,
  openUrl,
  openTabId,
  onOpened,
}: {
  chat: Chat
  open: boolean
  onClose(): void
  /** A page to open in the host's browser for this thread when the viewer shows. */
  openUrl?: string | null
  /** The tab to show first, such as the one a question asked the person to sign in on. */
  openTabId?: string | null
  onOpened?(): void
}) {
  // Only what it draws: another thread streaming redraws none of it.
  const store = useStoreFields((s) => ({
    language: s.language,
    computers: s.computers,
    online: s.isOnline(chat.computerId),
  }))
  const latest = useLatestStore()
  const t = (key: string) => translate(store.language, key)
  const [hosted, setHosted] = useState(false)
  const [hostManaged, setHostManaged] = useState(false)
  const [hostReason, setHostReason] = useState('')
  const [tabs, setTabs] = useState<BrowserTabInfo[]>([])
  const [externalURLs, setExternalURLs] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [revision, refresh] = useState(0)
  const online = store.online
  const viewOnly = store.computers?.find((host) => host.id === chat.computerId)?.access === 'viewer'
  // The viewer on screen is the person looking: the Browser pill stops saying a page is ready for them.
  const presented = usePagePresented(chat.computerId, chat.taskId, chat.items)
  useEffect(() => {
    if (open && presented && chat.taskId) seenPresented(chat.computerId, chat.taskId, chat.items)
  }, [open, presented, chat.computerId, chat.taskId, chat.items])
  useEffect(() => {
    if (viewOnly || !open || !online || !chat.taskId) return
    let active = true
    setStatus('Loading…')
    void latest()
      .invoke(chat.computerId, 'hostBrowser.status')
      .then((status) => {
        if (!active) return
        const viewable = status.viewable
        setHosted(viewable)
        setHostManaged(!!status.engine)
        setHostReason(
          !viewable
            ? 'No browser is running for this thread yet. Open Ramu on the computer, or turn on Host browser in Settings → Browser.'
            : '',
        )
      })
      .catch(() => {
        if (!active) return
        setHosted(false)
        setHostReason('Could not check the host browser. Try again.')
      })
    void latest()
      .invoke(chat.computerId, 'browser.activity', chat.taskId)
      .then(
        (result) => {
          if (!active) return
          setTabs(result.tabs)
          setExternalURLs(result.externalURLs ?? [])
          setStatus(result.available ? '' : 'Open Ramu on the execution host to use its integrated browser.')
        },
        (reason) => {
          if (!active) return
          setTabs([])
          const { text, values } = browserViewerProblem(reason instanceof Error ? reason.message : String(reason))
          setStatus(translate(latest().language, text, values))
        },
      )
    return () => {
      active = false
    }
  }, [chat.computerId, chat.taskId, open, online, revision, viewOnly, latest])
  if (!chat.taskId) return null
  const host = store.computers.find((computer) => computer.id === chat.computerId)?.name ?? chat.computerId
  // One full-screen surface for every state, so iOS never swaps modals while the host check finishes.
  return (
    <ViewerScreen open={open} onClose={onClose}>
      {open && hosted ? (
        <BrowserViewer
          chat={chat}
          hostManaged={hostManaged}
          onClose={onClose}
          openUrl={openUrl}
          openTabId={openTabId}
          onOpened={onOpened}
        />
      ) : (
        <View style={{ flex: 1 }}>
          <ViewerHeader title={t('Browser')} subtitle={host} closeLabel={t('Close browser')} onClose={onClose} />
          <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
            {viewOnly ? (
              <View style={{ padding: space.m }}>
                <T tone="text2">{VIEW_ONLY_BROWSER_NOTICE[store.language]}</T>
              </View>
            ) : (
              <View style={{ padding: space.m, gap: space.m }}>
                <T tone="text2">
                  {t(
                    'Website sign-ins and local addresses stay on this host. Paired owner devices can view its browser through the existing connection.',
                  )}
                </T>
                {hostReason ? <T tone="text2">{t(hostReason)}</T> : null}
                {!online ? (
                  <OfflineNote hostId={chat.computerId}>{t('Offline · last-known activity')}</OfflineNote>
                ) : status ? (
                  <T tone="text2">{t(status)}</T>
                ) : null}
                {tabs.map((tab) => (
                  <View key={tab.id} style={{ gap: space.s }}>
                    <T size={font.cardTitle} weight="600">
                      {tab.title || tab.url}
                    </T>
                    <T size={font.caption} tone="text2">
                      {tab.url}
                    </T>
                    {control(tab, chat) ? (
                      <T size={font.caption} tone="text2">
                        {t(control(tab, chat)!)}
                      </T>
                    ) : null}
                    {externalURLs.includes(tab.url) && canOpenBrowserLinkOnDevice(tab.url) ? (
                      <Button
                        size="sm"
                        kind="secondary"
                        title={t('Open in system browser')}
                        disabled={!online}
                        onPress={() => {
                          void Linking.openURL(tab.url).catch(() => setStatus('This link cannot be opened.'))
                        }}
                      />
                    ) : (
                      <T tone="text2">{t('Open this local or private address on the computer it belongs to.')}</T>
                    )}
                  </View>
                ))}
                {!status && online && !tabs.length ? <T tone="text2">{t('No browser tabs in this thread.')}</T> : null}
                <Button
                  size="sm"
                  kind="ghost"
                  title={t('Refresh')}
                  disabled={!online}
                  onPress={() => refresh((value) => value + 1)}
                />
              </View>
            )}
          </ScrollView>
        </View>
      )}
    </ViewerScreen>
  )
}
