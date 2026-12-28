import { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { contextLabel } from '@ramu/shared/chat/chatContext'
import { chatHostBlock } from '@ramu/shared/chat/conversations'
import { prefillPrompt } from '@ramu/shared/promptLink'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import { issueForHost, issueHome, withIssueLine, withIssueRepository, type ProjectIssue } from '@ramu/shared/issueStart'
import { ChatStartView } from '../components/ChatStartView'
import { useInAppChat } from '../components/ChatsSection'
import { Composer } from '../components/Composer'
import { IssueNotice } from '../components/IssueNotice'
import { KeyboardPadding } from '../components/Keyboard'
import { ReadableColumn } from '../components/ReadableColumn'
import { Header, Screen } from '../components/Screen'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { TrayButton } from '../components/TrayButton'
import { T } from '../components/ui'
import { useSay, useT } from '../i18n'
import { CircleDot, Layers, Monitor } from '../icons'
import { choiceSettings, draftChoice } from '../runtime/modelPick'
import { chatSentOn, newChatDraftKey, noteOpenedChat, openedChat, pickChatHost, whereNewChat } from '../runtime/newChat'
import { newChatContext, setNewChatContext, useNewChatContext } from '../runtime/newChatContext'
import {
  hostRepositories,
  issueHosts,
  projectIssues,
  useIssueProjects,
  issueFrom,
  useProjectIssue,
} from '../runtime/issueProject'
import { startChat } from '../runtime/startChat'
import { scoped, useLatestStore, useStore } from '../runtime/store'
import { useAgentDraft } from '../runtime/useAgentDraft'
import { font, space } from '../theme'
import { PickSheet } from '../components/PickSheet'

/**
 * A new chat before its first message, as on the desktop: the greeting over the message box.
 * Nothing exists on the host until the message is sent, so leaving leaves no empty chat behind.
 */
/** Puts an issue's project in the repository chosen or found for it. */
function placeIssue(host: string, current: ProjectIssue, repositoryId: string) {
  setNewChatContext(host, withIssueRepository(newChatContext(host), current, repositoryId))
  projectIssues.set(host, { ...current, placed: repositoryId, replaces: null })
}

export default function NewChatScreen() {
  const say = useSay()
  const t = useT()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const store = useStore()
  const latest = useLatestStore()
  const inAppOn = useInAppChat()
  const params = useLocalSearchParams<{ host?: string }>()
  const computers = store.computers.filter((computer) => computer.status !== 'revoked')
  const ids = computers.map((computer) => computer.id)
  // The button that opened this screen noted where the chat runs. A link did not: it follows the same rule until the
  // person writes something or picks a host, and stays put from then on.
  const [settled, setSettled] = useState(() => {
    const noted = openedChat()
    return noted && noted.host === params.host ? noted : null
  })
  const at =
    settled && ids.includes(settled.host)
      ? settled
      : (whereNewChat(store, inAppOn, store.selected, params.host ?? null) ?? {
          host: ids[0] ?? '',
          missed: null,
          standIn: false,
        })
  const { host, missed, standIn } = at
  const computer = computers.find((entry) => entry.id === host)
  const offline = !store.isOnline(host)
  const draftKey = newChatDraftKey(host)
  const begun = !!store.drafts[draftKey]?.trim()
  useEffect(() => {
    if (settled?.host === host || !begun) return
    const next = { host, missed, standIn }
    noteOpenedChat(latest(), next)
    setSettled(next)
  }, [settled, host, missed, standIn, begun, latest])
  const wanted = computers.find((entry) => entry.id === missed)
  const missing = wanted && chatHostBlock(store.isOnline(wanted.id), inAppOn(wanted.id))
  const preset = store.defaults[host]
  const agentDraft = useAgentDraft(host, null, draftKey, preset ?? DEFAULT_AGENT_SETTINGS, !!preset)
  const model = draftChoice(agentDraft.settings)
  const works = useNewChatContext(host)
  const addContext = () => router.push({ pathname: '/chat-context', params: { host } })
  const [picking, setPicking] = useState(false)
  // What the keyboard and the message box leave for the greeting.
  const [room, setRoom] = useState<number>()
  // Leaving while the message goes keeps the person where they went.
  const shown = useRef(true)
  useEffect(() => () => void (shown.current = false), [])

  const issue = useProjectIssue(host)
  const takesIssues = useIssueProjects(store, inAppOn)
  const home = issue && issueHome(issue.row, host, issueHosts(store))
  const found = home?.kind === 'here' ? home.project.id : null
  useEffect(() => {
    if (!issue) return
    if (!issue.filled) {
      latest().setDraft(draftKey, withIssueLine(latest().drafts[draftKey] ?? '', issue))
      setNewChatContext(host, withIssueRepository(newChatContext(host), issue, found))
      projectIssues.set(host, { ...issue, filled: true, placed: found, replaces: null })
    } else if (found && !issue.placed) placeIssue(host, issue, found)
    // `filled` and `placed` keep it to once per issue, and once its repository is known here.
  }, [issue, found, host, latest, draftKey])
  /** The issue leaves this host's page with the repository added for it. */
  const releaseIssue = () => {
    if (!issue) return
    setNewChatContext(host, withIssueRepository(newChatContext(host), { replaces: issue }, null))
    projectIssues.set(host, null)
  }
  const dropIssue = () => {
    if (issue && latest().drafts[draftKey] === issue.typed) latest().setDraft(draftKey, '')
    releaseIssue()
  }

  /** The message being written goes along to the other host, above anything already waiting there. */
  const runOn = (next: string) => {
    setPicking(false)
    pickChatHost(latest(), next)
    setSettled({ host: next, missed: null, standIn: false })
    if (next === host) return
    const text = latest().drafts[draftKey] ?? ''
    if (issue) {
      projectIssues.set(next, issueForHost(issue, !!text.trim()))
      releaseIssue()
    }
    if (text.trim()) {
      const target = newChatDraftKey(next)
      latest().setDraft(target, prefillPrompt(latest().drafts[target] ?? '', text))
      latest().setDraft(draftKey, '')
    }
  }

  return (
    <Screen>
      <Header align="center" title={say('New project')} />
      <KeyboardPadding style={{ flex: 1 }}>
        <ScrollView
          style={{ flex: 1 }}
          onLayout={(event) => setRoom(event.nativeEvent.layout.height - space.l * 2)}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.l }}
        >
          <ChatStartView room={room} />
        </ScrollView>
        <ReadableColumn style={{ paddingBottom: Math.max(insets.bottom, space.s) }}>
          {issue && home && !issue.placed && (home.kind !== 'unknown' || !works.length) ? (
            <IssueNotice
              issue={issue}
              home={home}
              host={host}
              onPlace={(id) => placeIssue(host, issue, id)}
              onStartThere={(target, projectId) => {
                if (takesIssues(target) !== false) return runOn(target)
                router.push({
                  pathname: '/new',
                  params: {
                    computer: target,
                    project: scoped(target, projectId),
                    ...issueFrom(issue.row, target),
                  },
                })
              }}
            />
          ) : null}
          <Composer
            key={draftKey}
            running={false}
            autoFocus
            draftKey={draftKey}
            computerId={host}
            offline={offline}
            placeholder={
              offline
                ? say('{0} is not reachable', { 0: computer?.name ?? say('the host') })
                : say('Describe the work, or ask a question')
            }
            onContext={host ? addContext : undefined}
            header={
              host && (computers.length > 1 || works.length || issue || (wanted && missing)) ? (
                <>
                  {computers.length > 1 ? (
                    <TrayButton icon={Monitor} label={computer?.name ?? t.computers} onPress={() => setPicking(true)} />
                  ) : null}
                  {works.length ? (
                    <TrayButton
                      icon={Layers}
                      label={contextLabel(works, hostRepositories(store.projects, host)) || say('Context')}
                      onPress={addContext}
                    />
                  ) : null}
                  {issue ? (
                    <TrayButton
                      icon={CircleDot}
                      label={issue.row.issue.key}
                      onPress={() =>
                        Alert.alert(issue.row.issue.key, issue.row.issue.title, [
                          { text: say('Cancel'), style: 'cancel' },
                          { text: say('Start without it'), onPress: dropIssue },
                        ])
                      }
                    />
                  ) : null}
                  {wanted && missing ? (
                    <T size={font.caption} tone="text2" accessibilityLiveRegion="polite" style={{ flexShrink: 1 }}>
                      {missing === 'offline'
                        ? say('{0} is offline', { 0: wanted.name })
                        : say('Projects are off on {0}', { 0: wanted.name })}
                    </T>
                  ) : null}
                </>
              ) : undefined
            }
            model={model}
            onModel={(next) => agentDraft.change(choiceSettings(agentDraft.settings, next))}
            onSend={async (text, _mode, attachments, context) => {
              if (offline) throw new Error(say('{0} is not reachable', { 0: computer?.name ?? say('the host') }))
              // Its conversation opens in this page's place at once and starts from there. One the host refuses comes
              // back here with everything it was sent with.
              const id = await startChat(latest(), host, {
                text,
                attachments,
                context,
                works: newChatContext(host),
                issue: projectIssues.get(host),
                model: draftChoice(await agentDraft.verify()),
              })
              setNewChatContext(host, [])
              projectIssues.set(host, null)
              chatSentOn(latest(), { host, standIn })
              if (shown.current) router.replace({ pathname: '/chat/[id]', params: { id, started: 'rise' } })
            }}
          />
        </ReadableColumn>
      </KeyboardPadding>
      <PickSheet open={picking} onClose={() => setPicking(false)} title={t.computers}>
        <SheetGroup>
          {computers.map((entry) => {
            const block = entry.id === host ? null : chatHostBlock(store.isOnline(entry.id), inAppOn(entry.id))
            return (
              <SheetOption
                key={entry.id}
                icon={Monitor}
                title={entry.name}
                help={block === 'chats-off' ? say('Projects off') : t[entry.status]}
                selected={entry.id === host}
                disabled={!!block}
                onPress={() => runOn(entry.id)}
              />
            )
          })}
        </SheetGroup>
      </PickSheet>
    </Screen>
  )
}
