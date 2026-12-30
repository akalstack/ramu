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
import { endFollow } from './endFollow'
import { PrintedText, TOOL_TEXT_CLASS, ToolPart } from './ToolText'

/** The thread whose commands the notes inside it are about; null where its host cannot be asked. */
export const CommandThread = createContext<string | null>(null)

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
  /** Drawn under a command in a tool row's card. */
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
  // A finished command opens at its first line; one that still prints keeps its newest in view.
  const [follow] = useState(() => endFollow(running))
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
      try {
        const answer = await ask()
        if (active) change((before) => commandAnswered(before, answer))
      } catch {
        if (active) change(commandReadFailed)
      }
      reading = false
      clearTimeout(timer)
      if (active && running && !document.hidden) timer = setTimeout(() => void load(), COMMAND_POLL_MS)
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
    if (pre.current) follow.follow(pre.current)
  }, [follow, read.output])
  const notice = commandReadNotice(read, running, !offline)
  const text = (className: string) => (
    <pre
      ref={pre}
      tabIndex={0}
      onScroll={({ currentTarget }) => follow.scrolled(currentTarget)}
      onWheel={({ currentTarget, deltaY }) => follow.wheel(currentTarget, deltaY)}
      className={`${TOOL_TEXT_CLASS} text-muted-foreground ${className}`}
    >
      {read.output ? (
        // Marked only once it is all here: lines still being printed are not searched again on every read.
        running ? (
          read.output
        ) : (
          <PrintedText text={read.output} />
        )
      ) : (
        t(running ? 'No output to show yet.' : 'No output')
      )}
    </pre>
  )
  return (
    <div className={fill ? 'flex min-h-0 flex-1 flex-col gap-1' : 'space-y-1'}>
      {notice && (
        <div
          className={`flex items-center gap-2 text-caption text-muted-foreground ${inTool ? 'px-2.5 pt-[7px]' : ''}`}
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
        <ToolPart
          label={t('Output')}
          copyLabel={t('Copy output')}
          copy={read.output}
          // The fill is on the box around the text, so its edges stay whole where the text fades.
          className={
            inTool
              ? undefined
              : `flex flex-col overflow-hidden rounded-(--radius-s) bg-(--code-bg) [--part-fill:var(--code-bg)] ${fill ? 'min-h-24 flex-1' : 'max-h-80'}`
          }
        >
          {text(inTool ? 'max-h-[260px] py-[7px] pl-2.5' : 'min-h-0 flex-1 py-2 pl-3')}
        </ToolPart>
      )}
    </div>
  )
}
