import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CommandOutput as CommandAnswer } from '@ramu/shared/api'
import { appendTerminal, terminalLog, type HeldTerminal } from '@ramu/shared/chat/backgroundCommands'
import {
  COMMAND_POLL_MS,
  NO_COMMAND_READ,
  commandAnswered,
  commandReadFailed,
  commandReadNotice,
  type CommandRead,
} from '@ramu/shared/chat/commandRead'
import { Button } from '@/components/desktop-button'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { t, useLanguage } from '../i18n'

/** The thread whose commands the notes inside it are about; null where its host cannot be asked. */
export const CommandThread = createContext<string | null>(null)

/** How close to its end an output counts as being read there, so new lines keep it in view. */
const END_SLACK = 24

/** What a command the provider runs has printed. */
export function CommandOutput({
  commandId,
  running = false,
  fill,
  inTool,
}: {
  commandId: string
  running?: boolean
  fill?: boolean
  /** Drawn as a tool row's Output section, inside its card. */
  inTool?: boolean
}) {
  const sessionId = useContext(CommandThread)
  const { invoke } = useHost()
  const ask = useCallback(() => invoke('agent.commandOutput', sessionId!, commandId), [invoke, sessionId, commandId])
  if (!sessionId) return null
  return <LiveOutput id={`${sessionId}:${commandId}`} ask={ask} running={running} fill={fill} inTool={inTool} />
}

/** What a command Ramu runs has printed, as plain text; only what is new since the last read is asked for. */
export function TerminalOutput({ termId, running, fill }: { termId: string; running: boolean; fill?: boolean }) {
  const { invoke } = useHost()
  const held = useRef<{ invoke: typeof invoke; termId: string; terminal: HeldTerminal } | null>(null)
  const ask = useCallback(async () => {
    const before = held.current?.invoke === invoke && held.current.termId === termId ? held.current.terminal : undefined
    const terminal = appendTerminal(
      before,
      await (before ? invoke('term.snapshot', termId, before.cursor) : invoke('term.snapshot', termId)),
    )
    held.current = { invoke, termId, terminal }
    return { output: terminalLog(terminal.output), truncated: terminal.cursor > terminal.output.length }
  }, [invoke, termId])
  return <LiveOutput id={termId} ask={ask} running={running} fill={fill} />
}

/**
 * What a background command has printed, as it prints it: read when this is first shown, every two seconds while the
 * command runs and the window is visible, and once more when it ends.
 */
function LiveOutput({
  id: key,
  ask,
  running,
  fill = false,
  inTool = false,
}: {
  id: string
  ask: () => Promise<CommandAnswer | null>
  running: boolean
  /** Takes the height it is given, instead of growing to a limit of its own. */
  fill?: boolean
  inTool?: boolean
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const [state, setState] = useState({ key, read: NO_COMMAND_READ })
  const [attempt, setAttempt] = useState(0)
  const pre = useRef<HTMLPreElement>(null)
  const atEnd = useRef(true)
  useEffect(() => {
    if (offline) return
    let active = true
    let reading = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const change = (next: (before: CommandRead) => CommandRead) =>
      setState((current) => {
        const before = current.key === key ? current.read : NO_COMMAND_READ
        const read = next(before)
        return current.key === key && read === before ? current : { key, read }
      })
    const load = async () => {
      if (reading) return
      reading = true
      let again = running
      try {
        const answer = await ask()
        if (active) change((before) => commandAnswered(before, answer))
      } catch (error) {
        if (active) change((before) => commandReadFailed(before, error))
        again &&= commandReadFailed(NO_COMMAND_READ, error).problem !== 'unsupported'
      }
      reading = false
      clearTimeout(timer)
      if (active && again && !document.hidden) timer = setTimeout(() => void load(), COMMAND_POLL_MS)
    }
    const visible = () => {
      if (!document.hidden && running) void load()
      else clearTimeout(timer)
    }
    document.addEventListener('visibilitychange', visible)
    void load()
    return () => {
      active = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [ask, key, running, offline, attempt])
  const read = state.key === key ? state.read : NO_COMMAND_READ
  useLayoutEffect(() => {
    if (pre.current && atEnd.current) pre.current.scrollTop = pre.current.scrollHeight
  }, [read.output])
  const notice = commandReadNotice(read, running, !offline)
  return (
    <div className={fill ? 'flex min-h-0 flex-1 flex-col gap-1' : inTool ? 'pt-2.5' : 'space-y-1'}>
      <span className={`text-caption font-medium text-muted-foreground ${inTool ? 'block px-3' : ''}`}>
        {t('Output')}
      </span>
      {notice && (
        <div
          className={`flex items-center gap-2 text-caption text-muted-foreground ${inTool ? 'px-3 pt-1' : ''}`}
          role="status"
        >
          {t(notice)}
          {!offline && read.problem === 'failed' && (
            <Button variant="link" size="xs" onClick={() => setAttempt((count) => count + 1)}>
              {t('Try again')}
            </Button>
          )}
        </div>
      )}
      {read.output !== null && (
        <pre
          ref={pre}
          tabIndex={0}
          aria-label={t('Output')}
          onScroll={({ currentTarget: element }) => {
            atEnd.current = element.scrollTop + element.clientHeight >= element.scrollHeight - END_SLACK
          }}
          className={
            inTool
              ? 'tool-output m-0 max-h-[260px] overflow-auto scroll-fade-y whitespace-pre-wrap break-words p-[6px_12px_10px] font-mono text-caption text-muted-foreground'
              : `m-0 ${fill ? 'min-h-24 flex-1' : 'max-h-80'} overflow-auto scroll-fade-y whitespace-pre-wrap break-words rounded-(--radius-s) bg-(--code-bg) p-[8px_12px] font-mono text-caption text-soft`
          }
        >
          {read.output || t(running ? 'No output to show yet.' : 'No output')}
        </pre>
      )}
    </div>
  )
}
