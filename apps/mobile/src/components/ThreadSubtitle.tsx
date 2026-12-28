import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { Monitor } from '../icons'
import { isConversation } from '@ramu/shared/chat/conversations'
import { rowEmphasis, rowStateWord } from '@ramu/shared/chat/threadRowFact'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { waitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { projectNamesHost } from '@ramu/shared/workspace/projectPlace'
import { useSay } from '../i18n'
import { useStoreFields } from '../runtime/store'
import { STANDALONE, type Chat, type Computer } from '../runtime/types'
import { font, useTheme } from '../theme'
import { ProjectIcon } from './ProjectIcon'
import { BAR_TEXT_CAP } from './Screen'
import { SwitchThreadsButton, ThreadsButton } from './StartedCounts'
import { StatusGlyph } from './StatusGlyph'
import { ConnectionDot, T } from './ui'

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
    { ongoing: 'accent', held: 'accent', 'needs-you': 'need', failed: 'bad', quiet: 'text2' } as const
  )[headerEmphasis]
  // The mark always comes with its word: a glyph alone under the title read as a stray red dot.
  const headerGlyph = headerWaits ? (
    <>
      <StatusGlyph
        status={headerWaits.tone === 'need' ? 'needs-you' : headerWaits.tone === 'bad' ? 'failed' : 'running'}
        size={11}
        label={null}
      />
      <T
        maxFontSizeMultiplier={BAR_TEXT_CAP}
        size={font.caption}
        tone={headerTone}
        numberOfLines={1}
        style={{ flexShrink: 1, minWidth: 0 }}
      >
        {`${tr(headerWaits.text, headerWaits.values)} ·`}
      </T>
    </>
  ) : headerStatus && headerKind && headerKind !== 'running' ? (
    <>
      <StatusGlyph status={headerKind} held={headerEmphasis === 'held'} size={11} />
      <T
        maxFontSizeMultiplier={BAR_TEXT_CAP}
        size={font.caption}
        tone={headerTone}
        numberOfLines={1}
        style={[{ flexShrink: 1, minWidth: 0 }, headerEmphasis === 'held' ? { opacity: 0.7 } : null]}
      >
        {`${tr(rowStateWord(headerStatus), headerStatus.values)} ·`}
      </T>
    </>
  ) : null
  return chat.projectId !== STANDALONE ? (
    // One short line: the thread's state and its project. Branch, host, checkout, model and origin are in the
    // details the title opens; the host is named here only while it is not reachable, since that blocks work.
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' }}>
      {chat.pending ? null : <SwitchThreadsButton id={chat.id} onPress={() => onThreads(null)} />}
      <View
        accessible
        accessibilityLabel={
          hostOnline
            ? tr('Repository {0}', { 0: project ?? '' })
            : tr('Repository {0} on {1}', { 0: project ?? '', 1: `${hostName} · ${hostStatus}` })
        }
        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1, minWidth: 0 }}
      >
        {headerGlyph}
        {projectEntry ? <ProjectIcon project={projectEntry} size={14} /> : null}
        <T
          maxFontSizeMultiplier={BAR_TEXT_CAP}
          size={font.caption}
          tone="text2"
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {project}
        </T>
        {hostOnline ? null : (
          <>
            <ConnectionDot status={hostBusy ? 'connecting' : (computer?.status ?? 'offline')} size={5} />
            <T
              maxFontSizeMultiplier={BAR_TEXT_CAP}
              size={font.caption}
              tone="text2"
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {hostBusy ? hostStatus : hostName}
            </T>
          </>
        )}
      </View>
    </View>
  ) : (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' }}>
      {inChat ? (
        <ThreadsButton chat={chat} onPress={onThreads} />
      ) : chat.pending ? null : (
        <SwitchThreadsButton id={chat.id} onPress={() => onThreads(null)} />
      )}
      {/* A chat waiting on its threads says so with the button's count, never twice. */}
      {inChat && headerWaits ? null : headerGlyph}
      {/* A project names its host only with several to tell apart, or while it is not reachable. */}
      {!inChat || projectNamesHost(shown.hosts, hostOnline) ? (
        <View
          accessible
          accessibilityLabel={`${hostName} · ${hostStatus}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1, minWidth: 0 }}
        >
          {/* The host's dot belongs to its icon, so a long line never pushes it into the actions. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 }}>
            <Monitor size={11} color={c.text2} />
            <ConnectionDot status={computer?.status ?? 'offline'} size={5} />
          </View>
          <T
            maxFontSizeMultiplier={BAR_TEXT_CAP}
            size={font.caption}
            tone="text2"
            numberOfLines={1}
            style={{ flexShrink: 1, minWidth: 0 }}
          >
            {hostName}
          </T>
        </View>
      ) : null}
    </View>
  )
}
