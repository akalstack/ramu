import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import {
  CAREFUL_HELP,
  CAREFUL_LABEL,
  levelOf,
  PERSON_LEVELS,
  PERSON_USES,
  toolUse,
  type PersonLevel,
  type PersonServer,
  type PersonServerChange,
  type PersonServerChoice,
  type PersonToolUse,
} from '@ramu/shared/personTools'
import { CHANNEL_APP_NAMES, type ChannelPeople } from '@ramu/shared/types'
import { REPOSITORIES_HELP } from '@ramu/shared/chatRepositories'
import { LoadingLine } from '../components/LoadingLine'
import { RepositoryPicks } from '../components/RepositoryPicks'
import { ActionError, Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { ChoiceRow, Hint, ToggleRow } from '../components/SettingRows'
import { Button, Card, Divider, SectionLabel } from '../components/ui'
import { useHostConnecting } from '../components/HostUnreachable'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useHostChanges } from '../runtime/useHostChanges'
import { usePeople } from '../runtime/usePeople'
import { space } from '../theme'

const messageOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))

/** What one person may do in the host's chat apps: their level, and the MCP servers they may use. */
export default function ChatPersonScreen() {
  const params = useLocalSearchParams<{ host?: string; id?: string }>()
  const say = useSay()
  const edge = useScrolledUnderBar()
  const store = useStore()
  const { invoke } = store
  const host = params.host ?? store.selected
  const { people, error, online, put } = usePeople(host)
  const connecting = useHostConnecting(host)
  const person = people?.people.find((entry) => entry.id === params.id)
  const [choices, setChoices] = useState<PersonServerChoice[] | null>(null)
  const [changes, setChanges] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const usesTools = !!person?.servers
  useHostChanges(host, ['mcp:changed'], () => setChanges((value) => value + 1))
  useEffect(() => {
    if (!online || !usesTools) return
    let current = true
    invoke(host, 'channels.person.servers').then(
      (next) => current && setChoices(next),
      (reason: unknown) => current && setFailed(messageOf(reason)),
    )
    return () => {
      current = false
    }
  }, [host, online, usesTools, invoke, changes])
  const run = (work: Promise<ChannelPeople>) => {
    setBusy(true)
    setFailed(null)
    void work.then(put, (reason: unknown) => setFailed(messageOf(reason))).finally(() => setBusy(false))
  }
  const change = (serverId: string, next: PersonServerChange) =>
    run(invoke(host, 'channels.person.server', person!.id, serverId, next))
  const level = person ? levelOf(person) : 'none'
  const addable = choices?.filter((choice) => !choice.off && !person?.servers?.some(({ id }) => id === choice.id)) ?? []
  const title = person?.called ?? say('Person')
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
        {!people ? (
          online || connecting ? (
            error ? null : (
              <LoadingLine label={say('Loading people…')} />
            )
          ) : (
            <Hint>{say('This host is not reachable right now.')}</Hint>
          )
        ) : !person || person.access === 'owner' ? (
          <Hint>{say('This person is not in People any more.')}</Hint>
        ) : (
          <>
            <Hint>
              {person.accounts.map((account) => `${CHANNEL_APP_NAMES[account.kind]} · ${account.name}`).join(', ')}
            </Hint>
            <View style={{ height: space.s }} />
            <Card style={{ marginHorizontal: space.l }}>
              <ChoiceRow
                title={say('Access')}
                help={say(PERSON_LEVELS.find((entry) => entry.id === level)!.help)}
                value={level}
                options={PERSON_LEVELS.map((entry) => ({ value: entry.id, label: say(entry.label) }))}
                disabled={busy}
                onChange={(value) =>
                  run(invoke(host, 'channels.person.update', person.id, { access: value as PersonLevel }))
                }
              />
            </Card>
            {person.servers ? (
              !choices ? (
                <LoadingLine label={say('Loading MCP servers…')} />
              ) : (
                <>
                  {person.servers.map((server) => {
                    const choice = choices.find((entry) => entry.id === server.id)
                    // One that was removed from the host does nothing, so there is nothing to show.
                    return choice ? (
                      <Server
                        key={server.id}
                        server={server}
                        choice={choice}
                        busy={busy}
                        onChange={(next) => change(server.id, next)}
                      />
                    ) : null
                  })}
                  <SectionLabel>{say('MCP servers')}</SectionLabel>
                  <Hint>
                    {addable.length || person.servers.length
                      ? say('Works on all their accounts, and only for messages they write.')
                      : say('Turn on an MCP server in Customize first.')}
                  </Hint>
                  {addable.length ? (
                    <Card style={{ marginHorizontal: space.l, marginTop: space.s }}>
                      <ChoiceRow
                        title={say('Add an MCP server')}
                        value={null}
                        options={addable.map((choice) => ({ value: choice.id, label: choice.name }))}
                        disabled={busy}
                        onChange={(id) => change(String(id), { use: 'ask' })}
                      />
                    </Card>
                  ) : null}
                </>
              )
            ) : null}
            {person.repositories && people.repositories?.choices.length ? (
              <RepositoryPicks
                help={say(REPOSITORIES_HELP)}
                picked={person.repositories}
                choices={people.repositories.choices}
                disabled={busy}
                onChange={(id, on) => run(invoke(host, 'channels.repository', { person: person.id }, id, on))}
              />
            ) : null}
          </>
        )}
      </PageScrollView>
    </Screen>
  )
}

function Server({
  server,
  choice,
  busy,
  onChange,
}: {
  server: PersonServer
  choice: PersonServerChoice
  busy: boolean
  onChange: (change: PersonServerChange) => void
}) {
  const say = useSay()
  const [open, setOpen] = useState(false)
  const uses = PERSON_USES.map(({ id, label }) => ({ value: id, label: say(label) }))
  return (
    <>
      <SectionLabel>{choice.name}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ChoiceRow
          title={say('How {0} works for them', { 0: choice.name })}
          help={choice.off ? say('Off in Customize') : undefined}
          value={server.use}
          options={uses}
          disabled={busy}
          onChange={(use) => onChange({ use: use as PersonToolUse })}
        />
        {server.use === 'free' ? (
          <>
            <Divider inset={space.l} />
            <ToggleRow
              title={say(CAREFUL_LABEL)}
              help={say(CAREFUL_HELP)}
              value={server.careful}
              disabled={busy}
              onChange={(careful) => onChange({ careful })}
            />
          </>
        ) : null}
        {open
          ? choice.tools.map((tool) => (
              <View key={tool.name}>
                <Divider inset={space.l} />
                <ChoiceRow
                  title={tool.name}
                  help={
                    tool.always
                      ? say('The server says it always needs you')
                      : tool.guarded
                        ? say('Better to ask')
                        : undefined
                  }
                  value={toolUse(server, tool)}
                  options={uses}
                  disabled={busy || !!tool.always}
                  onChange={(use) => onChange({ tool: { name: tool.name, use: use as PersonToolUse } })}
                />
              </View>
            ))
          : null}
      </Card>
      <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l, paddingTop: space.s }}>
        {choice.tools.length ? (
          <Button
            size="sm"
            kind="secondary"
            title={open ? say('Hide tools') : say('Tools')}
            onPress={() => setOpen(!open)}
          />
        ) : null}
        <Button
          size="sm"
          kind="ghost"
          title={say('Remove')}
          accessibilityLabel={say('Remove {0}', { 0: choice.name })}
          disabled={busy}
          onPress={() =>
            Alert.alert(say('Remove {0}?', { 0: choice.name }), say('They can’t use it any more, from now on.'), [
              { text: say('Cancel'), style: 'cancel' },
              { text: say('Remove'), style: 'destructive', onPress: () => onChange({ use: null }) },
            ])
          }
        />
      </View>
    </>
  )
}
