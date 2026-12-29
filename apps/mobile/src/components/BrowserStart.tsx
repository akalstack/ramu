import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { recentPages } from '@ramu/shared/browserStart'
import { closedTabs } from '@ramu/shared/closedBrowserTabs'
import { serverName, serverUrl } from '@ramu/shared/servers'
import type { BrowserProfileInfo } from '@ramu/shared/types/browser'
import { useSay } from '../i18n'
import { Globe, Server } from '../icons'
import { useLatestStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { serverAddress, useThreadServers } from '../runtime/useThreadServers'
import { font, space } from '../theme'
import { ListRow } from './ListRow'
import { PickSheet } from './PickSheet'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, GroupLabel, T } from './ui'

/**
 * What the browser shows before a tab has an address: the thread's own servers, then the pages closed in it. Each part
 * is left out when it has nothing. The keyboard stays down until the person taps the address.
 */
export function BrowserStart({
  chat,
  hostName,
  profileId,
  onProfile,
  onOpen,
}: {
  chat: Chat
  hostName: string
  /** The profile picked for this tab; the host's own default without one. */
  profileId: string | undefined
  onProfile(id: string): void
  onOpen(url: string): void
}) {
  const say = useSay()
  const latest = useLatestStore()
  const { servers } = useThreadServers(chat, true, '')
  const pages = servers.filter((server) => server.web)
  const recent = chat.taskId ? recentPages(closedTabs(chat.computerId, chat.taskId)) : []
  const [profiles, setProfiles] = useState<BrowserProfileInfo[]>([])
  const [hostDefault, setHostDefault] = useState('default')
  const [picking, setPicking] = useState(false)
  useEffect(() => {
    let active = true
    const host = chat.computerId
    void latest()
      .invoke(host, 'hostBrowser.profiles')
      .then((catalog) => active && setProfiles(catalog.error ? [] : catalog.profiles))
      // A desktop's own browser keeps its list to itself, and nothing is shown then.
      .catch(() => {})
    void latest()
      .invoke(host, 'settings.app.get')
      .then((saved) => active && setHostDefault(saved.agentBrowser?.defaultProfileId ?? 'default'))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [chat.computerId, latest])
  const nameOf = (profile: BrowserProfileInfo) => (profile.builtin ? say(profile.name) : profile.name)
  const current = profiles.find((profile) => profile.id === (profileId ?? hostDefault))
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: space.xl }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {pages.length ? (
        <>
          <GroupLabel>{say('Running here')}</GroupLabel>
          {pages.map((server) => {
            const address = serverAddress(server)
            return (
              <ListRow
                key={`${server.pid}:${server.port}`}
                lead={<Server size={18} />}
                title={serverName(server) || address}
                reason={address}
                onPress={() => onOpen(serverUrl(server))}
              />
            )
          })}
        </>
      ) : null}
      {recent.length ? (
        <>
          <GroupLabel>{say('Recent')}</GroupLabel>
          {recent.map((page) => (
            <ListRow
              key={page.url}
              lead={<Globe size={18} />}
              title={page.title}
              reason={page.site}
              onPress={() => onOpen(page.url)}
            />
          ))}
        </>
      ) : null}
      {pages.length || recent.length ? null : (
        <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.xl }}>
          {say('Type an address or search')}
        </T>
      )}
      {current ? (
        <View style={{ alignItems: 'flex-start', paddingHorizontal: space.s, paddingTop: space.m }}>
          <Button
            size="sm"
            kind="ghost"
            title={say('On {0}: {1} profile', { 0: hostName, 1: nameOf(current) })}
            onPress={() => setPicking(true)}
          />
        </View>
      ) : null}
      <PickSheet open={picking} onClose={() => setPicking(false)} title={say('Browser profile')}>
        <SheetGroup>
          {profiles.map((profile) => (
            <SheetOption
              key={profile.id}
              title={nameOf(profile)}
              selected={profile.id === current?.id}
              onPress={() => {
                onProfile(profile.id)
                setPicking(false)
              }}
            />
          ))}
        </SheetGroup>
        <T tone="text2" size={font.caption} style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
          {say('Sign-ins from Chrome, Edge or Firefox are imported at {0} itself.', { 0: hostName })}
        </T>
      </PickSheet>
    </ScrollView>
  )
}
