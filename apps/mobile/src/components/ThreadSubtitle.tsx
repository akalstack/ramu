import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { Clock, Monitor } from '../icons'
import { isConversation } from '@ramu/shared/chat/conversations'
import { rowEmphasis, rowStateWords } from '@ramu/shared/chat/threadRowFact'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { waitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { projectNamesHost } from '@ramu/shared/workspace/projectPlace'
import { useSay } from '../i18n'
import { momentText } from '../runtime/momentText'
import { useStoreFields } from '../runtime/store'
import { STANDALONE, type Chat, type Computer } from '../runtime/types'
import { useTheme } from '../theme'
import { FittingLine, type FittingPart } from './FittingLine'
import { ProjectIcon } from './ProjectIcon'
import { SwitchThreadsButton, ThreadsButton } from './StartedCounts'
import { StatusGlyph } from './StatusGlyph'
import { ConnectionDot } from './ui'

const LINE = { flexDirection: 'row', alignItems: 'center', gap: 5, width: '100%' } as const

/** What the thread's host is doing, in words. */
export const hostStatusText = (computer: Computer | undefined, tr: (text: string) => string) =>
  computer?.status === 'online'
    ? computer.busy
      ? tr('Host busy · catching up')
      : tr('Online')
    : computer?.status === 'connecting'
      ? tr('Connecting…')
      : tr('Offline')

/**
 * The line under a thread's title: its state and its repository, or for a project its threads and, where it helps, its
 * host. It reads what it needs itself, so the screen that opens first and the one that takes over from it draw the same.
 */
export function ThreadSubtitle({
  chat,
  onThreads,
}: {
  chat: Chat
  onThreads: ComponentProps<typeof ThreadsButton>['onPress']
}) {
  const tr = useSay()
  const { c } = useTheme()
  const shown = useStoreFields((s) => ({
    computer: s.computers.find((entry) => entry.id === chat.computerId),
    hosts: s.computers.length,
    projectEntry: chat.projectId === STANDALONE ? undefined : s.projects.find((p) => p.id === chat.projectId),
  }))
  const { computer, projectEntry } = shown
  const project = projectEntry?.name
  const inChat = isConversation(chat)
  const hostName = computer?.name ?? tr('Host unavailable')
  const hostBusy = computer?.status === 'online' && !!computer.busy
  const hostStatus = hostStatusText(computer, tr)
  // A busy host is named in the header like one that is not reachable, since work waits on it either way.
  const hostOnline = computer?.status === 'online' && !hostBusy
  // The thread's state in the one status language, first in the header's line, read from the same live rule as its
  // row: a wait on threads says how many still work and clears once they ended, or when the chat itself works.
  const headerGoal = chat.goal
  const headerStatus = chat.pending ? null : threadStatus(chat, false, headerGoal)
  const headerWaits = headerStatus ? waitedThreadsLine(threadLifecycle(chat, headerGoal).waiting, chat.waitingOn) : null
  // A running thread already shows it works at the end of the chat, so the header marks only what needs a look.
  const headerKind = headerStatus ? statusKind(headerStatus) : null
  const headerEmphasis = rowEmphasis(headerStatus, headerWaits)
  const headerTone = (
    { ongoing: 'accent', held: 'text2', 'needs-you': 'need', failed: 'bad', quiet: 'text2' } as const
  )[headerEmphasis]
  const waits = headerWaits && tr(headerWaits.text, headerWaits.values)
  const state = headerStatus && headerKind && headerKind !== 'running' && rowStateWords(headerStatus, tr, momentText)
  // A project waiting on its threads says so with the button's count, never twice.
  const stands: FittingPart[] =
    inChat && waits
      ? []
      : waits
        ? [
            {
              mark:
                headerWaits.tone === 'quiet' ? (
                  <Clock size={11} color={c.text2} />
                ) : (
                  <StatusGlyph status={headerWaits.tone === 'need' ? 'needs-you' : 'failed'} size={11} label={null} />
                ),
              markWidth: 11,
              word: `${waits} ·`,
              tone: headerTone,
              rank: 0,
            },
          ]
        : state
          ? [
              {
                mark:
                  headerEmphasis === 'held' ? (
                    <Clock size={11} color={c.text2} />
                  ) : (
                    <StatusGlyph status={headerKind!} size={11} label={null} />
                  ),
                markWidth: 11,
                word: `${state} ·`,
                tone: headerTone,
                rank: 0,
              },
            ]
          : []
  const spoken = stands.length ? [waits || state] : []
  const button = inChat ? (
    <ThreadsButton chat={chat} onPress={onThreads} />
  ) : chat.pending ? null : (
    <SwitchThreadsButton id={chat.id} onPress={() => onThreads(null)} />
  )
  if (chat.projectId !== STANDALONE) {
    // One short line: the thread's state and its project. Branch, host, checkout, model and origin are in the
    // details the title opens; the host is named here only while it is not reachable, since that blocks work.
    const place = hostOnline
      ? tr('Repository {0}', { 0: project ?? '' })
      : tr('Repository {0} on {1}', { 0: project ?? '', 1: `${hostName} · ${hostStatus}` })
    return (
      <View style={LINE}>
        {button}
        <FittingLine
          label={[...spoken, place].join(' · ')}
          parts={[
            ...stands,
            ...(projectEntry
              ? [
                  {
                    mark: <ProjectIcon project={projectEntry} size={14} />,
                    markWidth: 14,
                    word: projectEntry.name,
                    rank: 2,
                  },
                ]
              : []),
            ...(hostOnline
              ? []
              : [
                  {
                    mark: <ConnectionDot status={hostBusy ? 'connecting' : (computer?.status ?? 'offline')} size={5} />,
                    markWidth: 5,
                    word: hostBusy ? hostStatus : hostName,
                    rank: 1,
                  },
                ]),
          ]}
        />
      </View>
    )
  }
  // A project names its host only with several to tell apart, or while it is not reachable.
  const namesHost = !inChat || projectNamesHost(shown.hosts, hostOnline)
  const parts: FittingPart[] = [
    ...stands,
    ...(namesHost
      ? [
          {
            // The host's dot belongs to its icon.
            mark: (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                <Monitor size={11} color={c.text2} />
                <ConnectionDot status={computer?.status ?? 'offline'} size={5} />
              </View>
            ),
            markWidth: 19,
            word: hostName,
            rank: 1,
          },
        ]
      : []),
  ]
  return (
    <View style={LINE}>
      {button}
      {parts.length ? (
        <FittingLine
          label={[...spoken, ...(namesHost ? [`${hostName} · ${hostStatus}`] : [])].join(' · ')}
          parts={parts}
        />
      ) : null}
    </View>
  )
}
