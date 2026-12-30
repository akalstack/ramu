import { useMemo, useState } from 'react'
import { Alert, View } from 'react-native'
import { latestTasks } from '@ramu/shared/chat/agentTasks'
import { commandState } from '@ramu/shared/chat/backgroundCommands'
import { commandReadNotice } from '@ramu/shared/chat/commandRead'
import { helperActions, helperActive } from '@ramu/shared/chat/helperPresentation'
import { toolAsk, toolInputText } from '@ramu/shared/chat/toolLog'
import { useSay } from '../i18n'
import { useOpenTerminalLink } from '../runtime/openFile'
import { useStore } from '../runtime/store'
import { useEarlierRead } from '../runtime/useEarlierRead'
import type { Chat } from '../runtime/types'
import { useCommandOutput } from '../runtime/useCommandOutput'
import { liveCommand } from '../runtime/useThreadCommands'
import { canWriteHost } from '../runtime/viewerAccess'
import { font, space } from '../theme'
import { HelperTime } from './Helpers'
import { LogAction, LogBody, type LogTab } from './ToolLog'
import { Button, Sheet, T } from './ui'

/** A background command, the provider's own or one Ramu runs: what it has printed, as it prints it, the command itself, and Stop. */
export function CommandSheet({
  command,
  open,
  onClose,
  chat,
}: {
  /** Its id, and the name the agent gave it. */
  command: { id: string; name: string; /** Ramu runs it, not the provider. */ terminal?: boolean }
  open: boolean
  onClose: () => void
  chat: Chat
}) {
  const store = useStore()
  const say = useSay()
  const [tab, setTab] = useState<LogTab>('output')
  const { computerId, sessionId } = chat
  // Read from the thread each time it changes, so the sheet stays open and says so when the command ends.
  const { task, found, input, ask } = useMemo(() => {
    const events = sessionId ? store.eventsOf(computerId, sessionId) : []
    const task = latestTasks(events).find((entry) => entry.agentId === command.id)
    const call = task?.toolUseId
      ? events.find((event) => event.kind === 'tool-use' && event.toolUseId === task.toolUseId)
      : undefined
    return {
      task,
      found: !!command.terminal || (!!task && (!task.toolUseId || !!call)),
      input: (call?.kind === 'tool-use' && toolInputText(call.input, true)) || command.name,
      ask: (call?.kind === 'tool-use' && toolAsk(call.input, true)) || { command: command.name, fields: [] },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes when the thread changes; the events it reads are current as of that run
  }, [chat.items, chat.commands, computerId, sessionId, command.id, command.name, command.terminal])
  const online = store.isOnline(computerId)
  // One started before the turns held here is read from there.
  useEarlierRead(chat, open && !found)
  const active = !!task && helperActive(task)
  const { read, terminal, retry } = useCommandOutput({
    computerId,
    sessionId: sessionId ?? undefined,
    commandId: open ? command.id : null,
    ...(command.terminal ? { terminalOf: chat.taskId } : {}),
    running: active,
    online,
  })
  const running = active || (!!terminal && liveCommand(terminal))
  const host = store.computers.find((entry) => entry.id === computerId)
  const stoppable = !!task && !!sessionId && helperActions(task, online).canStop && canWriteHost(host)
  const stop = () =>
    Alert.alert(say('Stop this command?'), say('The main thread keeps going.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Stop'),
        style: 'destructive',
        onPress: () =>
          void store
            .invoke(computerId, 'agent.stopTask', sessionId!, command.id)
            .catch((error) => Alert.alert(say('Could not stop'), String(error))),
      },
    ])
  const notice = commandReadNotice(read, running, online)
  const state = (
    task
      ? commandState({ kind: 'provider', id: task.agentId, name: task.name, task })
      : terminal
        ? commandState({ kind: 'terminal', id: terminal.id, name: command.name, terminal })
        : []
  )
    .map((part) => say(part))
    .join(' · ')
  const openLink = useOpenTerminalLink(computerId, chat.taskId)
  return (
    <Sheet open={open} onClose={onClose} title={command.name} presentation="screen" scroll={false}>
      <LogBody
        tab={tab}
        onTab={setTab}
        input={input}
        ask={ask}
        output={read.output ?? ''}
        complete={read.output !== null}
        follow={running}
        empty={read.output === null ? '' : say(running ? 'No output to show yet.' : 'No output')}
        header={
          state ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T size={font.caption} tone={(task?.status ?? terminal?.state) === 'failed' ? 'bad' : 'text2'}>
                {online ? state : `${say('Last known')} · ${state}`}
              </T>
              {task ? <HelperTime task={task} online={online} /> : null}
            </View>
          ) : null
        }
        notice={
          notice ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <T size={font.caption} tone="text2" style={{ flex: 1 }}>
                {say(notice)}
              </T>
              {online && read.problem === 'failed' ? <LogAction label={say('Try again')} onPress={retry} /> : null}
            </View>
          ) : null
        }
        onLink={(kind, text) => void openLink(kind, text, undefined)}
      >
        {stoppable ? <Button kind="secondary" title={say('Stop')} onPress={stop} /> : null}
      </LogBody>
    </Sheet>
  )
}
