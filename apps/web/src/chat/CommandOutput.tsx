import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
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

/**
 * What a background command has printed, as it prints it: read when this is first shown, every two seconds while the
 * command runs and the window is visible, and once more when it ends.
 */
export function CommandOutput({ commandId, running = false }: { commandId: string; running?: boolean }) {
  useLanguage()
  const sessionId = useContext(CommandThread)
  const { invoke } = useHost()
  const { offline } = useHostConnection()
  const key = `${sessionId}:${commandId}`
  const [state, setState] = useState({ key, read: NO_COMMAND_READ })
  const [attempt, setAttempt] = useState(0)
  const pre = useRef<HTMLPreElement>(null)
  const atEnd = useRef(true)
  useEffect(() => {
    if (!sessionId || offline) return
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
        const answer = await invoke('agent.commandOutput', sessionId, commandId)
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
  }, [invoke, key, sessionId, commandId, running, offline, attempt])
  const read = state.key === key ? state.read : NO_COMMAND_READ
  useLayoutEffect(() => {
    if (pre.current && atEnd.current) pre.current.scrollTop = pre.current.scrollHeight
  }, [read.output])
  if (!sessionId) return null
  const notice = commandReadNotice(read, running, !offline)
  return (
    <div className="space-y-1">
      <span className="text-caption font-medium text-muted-foreground">{t('Output')}</span>
      {notice && (
        <div className="flex items-center gap-2 text-caption text-muted-foreground" role="status">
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
          className="m-0 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-(--radius-s) bg-(--code-bg) p-[8px_12px] font-mono text-caption text-soft"
        >
          {read.output || t(running ? 'No output to show yet.' : 'No output')}
        </pre>
      )}
    </div>
  )
}
