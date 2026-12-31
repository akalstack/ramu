import { useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { GROUP_REPOSITORIES_HELP, groupReaderKey } from '@ramu/shared/chatRepositories'
import { LoadingLine } from '../components/LoadingLine'
import { RepositoryPicks } from '../components/RepositoryPicks'
import { ActionError, Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { Hint } from '../components/SettingRows'
import { useHostConnecting } from '../components/HostUnreachable'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { usePeople } from '../runtime/usePeople'
import { space } from '../theme'

/** What the people of one allowed group may read there. */
export default function ChatGroupScreen() {
  const params = useLocalSearchParams<{ host?: string; channel?: string; group?: string; name?: string }>()
  const say = useSay()
  const edge = useScrolledUnderBar()
  const store = useStore()
  const host = params.host ?? store.selected
  const { people, error, online, put } = usePeople(host)
  const connecting = useHostConnecting(host)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const channel = params.channel ?? ''
  const group = params.group ?? ''
  const title = say('Group {0}', { 0: params.name ?? '' })
  const change = (id: string, on: boolean) => {
    setBusy(true)
    setFailed(null)
    void store
      .invoke(host, 'channels.repository', { channel, group }, id, on)
      .then(put, (reason: unknown) => setFailed(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false))
  }
  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={title} />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{title}</LargeTitle>
        {(failed ?? error) ? (
          <ActionError style={{ paddingHorizontal: space.l }}>{failed ?? error ?? ''}</ActionError>
        ) : null}
        {people?.repositories?.choices.length ? (
          <RepositoryPicks
            help={say(GROUP_REPOSITORIES_HELP)}
            picked={people.repositories.groups[groupReaderKey(channel, group)] ?? []}
            choices={people.repositories.choices}
            disabled={busy}
            onChange={change}
          />
        ) : people ? (
          <Hint>{say('Add a project with a repository on this host first.')}</Hint>
        ) : online || connecting ? (
          error ? null : (
            <LoadingLine label={say('Loading people…')} />
          )
        ) : (
          <Hint>{say('This host is not reachable right now.')}</Hint>
        )}
      </PageScrollView>
    </Screen>
  )
}
