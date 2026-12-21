import { runningWork } from '@ramu/shared/chat/runningWork'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { serverName } from '@ramu/shared/servers'
import type { ComponentProps } from 'react'
import { useSay } from '../i18n'
import { SquareTerminal } from '../icons'
import type { Chat } from '../runtime/types'
import { useThreadCommands } from '../runtime/useThreadCommands'
import { serverAddress, useThreadServers } from '../runtime/useThreadServers'
import type { RowChip } from './ActivityPill'
import { useAsideChip } from './AsideNotice'
import { useBrowserChip } from './BrowserNotice'
import { useScreenChips } from './ComputerUseNotice'
import { useCheckpointChip } from './ContinueFromCheckpoint'
import { useRecordingChip } from './Recording'
import { RunningSheet } from './RunningSheet'
import { ThreadActivity } from './ThreadActivity'

/**
 * What is live in a thread, above the phone's message box: its activity and the tools it uses as one row of chips, and
 * the sheet of what it keeps running. Each chip leaves with what it stands for; the thread as a whole is in its details.
 */
export function ThreadChips({
  chat,
  browserTabs,
  terminal,
  runningOpen,
  onRunning,
  onTool,
  onAside,
  onTerminal,
  onOpenPage,
  ...activity
}: Omit<ComponentProps<typeof ThreadActivity>, 'tools'> & {
  chat: Chat
  browserTabs: BrowserTabInfo[]
  /** The person's own terminal is open in the thread. */
  terminal: boolean
  /** The sheet of servers and commands, which the thread's menu opens too. */
  runningOpen: boolean
  onRunning(open: boolean): void
  onTool(tool: 'browser' | 'computer' | 'device'): void
  onAside(): void
  onTerminal(): void
  /** Opens a page in the thread's browser on the host, where a localhost address resolves. */
  onOpenPage(url: string): void
}) {
  const say = useSay()
  const commands = useThreadCommands(chat)
  const servers = useThreadServers(chat, runningOpen, commands.commands.map((command) => command.id).join(' '))
  const running = runningWork(servers.servers, commands.commands)
  const names = [
    ...running.servers.map(({ server }) => serverName(server) || serverAddress(server)),
    ...running.commands.map((command) => command.name),
  ].join(', ')
  const tools: (RowChip | null)[] = [
    useRecordingChip(chat),
    useCheckpointChip(chat),
    useBrowserChip(chat, browserTabs, () => onTool('browser')),
    ...useScreenChips(chat, onTool),
    running.count
      ? {
          key: 'running',
          place: 'running',
          icon: SquareTerminal,
          // A fixed name and a count, as the desktop's chip, so the row holds still. The agent waiting on a command is
          // not the person being needed, so it adds no badge; the working line says which.
          label: say('Running'),
          count: running.count,
          accessibilityLabel: `${say('Running')}, ${names}`,
          detail: names,
          onPress: () => onRunning(true),
        }
      : null,
    terminal
      ? {
          key: 'terminal',
          place: 'terminal',
          icon: SquareTerminal,
          label: say('Terminal'),
          accessibilityLabel: say('Terminal'),
          iconOnly: true,
          onPress: onTerminal,
        }
      : null,
    useAsideChip(chat, onAside),
  ]
  return (
    <>
      <ThreadActivity chat={chat} {...activity} tools={tools.filter((chip) => chip !== null)} />
      <RunningSheet
        chat={chat}
        running={running}
        servers={servers}
        commands={commands}
        open={runningOpen}
        onClose={() => onRunning(false)}
        onOpenPage={onOpenPage}
      />
    </>
  )
}
