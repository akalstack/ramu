import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Check, Copy } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ClampedText } from '@/components/clamped-text'
import { diffLines, type ToolAsk } from '@ramu/shared/chat/toolLog'
import { errorText } from '../lib/errors'
import { useColorizedLines } from '../editor/colorize'
import { t, useLanguage } from '../i18n'

/** A longer command stays plain: colouring it would hold up the row it opens in. */
const MAX_COLORED = 10_000

/** Text of a tool as it was printed. Its right side is kept free for the copy button, so nothing moves around it. */
export const TOOL_TEXT_CLASS =
  'm-0 overflow-auto scroll-fade-y whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-caption'

/** Text with its own copy button in the corner. `label` names the part for a screen reader; nothing on screen does. */
export function ToolPart({
  label,
  copyLabel,
  copy,
  className,
  children,
}: {
  label: string
  copyLabel: string
  copy: string
  className?: string
  children: ReactNode
}) {
  useLanguage()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  const run = async () => {
    try {
      // Loaded on use, so a transcript can be drawn where there is no app bridge.
      const { copyText } = await import('../ipc')
      await copyText(copy)
      setCopied(true)
    } catch (error) {
      const { notifyError } = await import('./Notifications')
      notifyError(errorText(error), copyLabel)
    }
  }
  return (
    <div role="group" aria-label={label} className={cn('relative min-w-0', className)}>
      {children}
      {copy && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute top-1 right-1 text-muted-foreground"
          aria-label={copied ? t('Copied') : copyLabel}
          title={copied ? t('Copied') : copyLabel}
          onClick={() => void run()}
        >
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
        </Button>
      )}
    </div>
  )
}

function ColoredCommand({ command }: { command: string }) {
  const lines = useColorizedLines(command, 'bash')
  if (!lines) return command
  // Monaco's colorizer escapes the source and returns only its own token spans.
  return <span className="monaco-colorized" dangerouslySetInnerHTML={{ __html: lines.join('<br/>') }} />
}

/** A command as it ran, in a quiet box of its own with the prompt before it. */
export function CommandBox({ command, className }: { command: string; className?: string }) {
  useLanguage()
  return (
    <ToolPart
      label={t('Input')}
      copyLabel={t('Copy command')}
      copy={command}
      className={cn('rounded-(--radius-s) border border-border', className)}
    >
      <span
        aria-hidden="true"
        className="absolute top-[7px] left-2.5 font-mono text-caption text-muted-foreground/70 select-none"
      >
        $
      </span>
      <pre className={cn(TOOL_TEXT_CLASS, 'max-h-48 py-[7px] pr-9 pl-6 text-foreground')}>
        {command.length > MAX_COLORED ? command : <ColoredCommand command={command} />}
      </pre>
    </ToolPart>
  )
}

/** What a call was given: its command in a box, an object as named fields, anything else as the text it was. */
export function ToolAsked({ ask, className }: { ask: ToolAsk; className?: string }) {
  useLanguage()
  return (
    <div className={cn('tool-input flex min-w-0 flex-col gap-2', className)}>
      {ask.command !== undefined && <CommandBox command={ask.command} />}
      {ask.fields.length > 0 && (
        <dl
          aria-label={ask.command === undefined ? t('Input') : undefined}
          className="m-0 max-h-64 space-y-1 overflow-auto scroll-fade-y text-caption"
        >
          {ask.fields.map(({ name, value }) => (
            <div key={name} className="flex gap-3">
              <dt className="w-24 flex-none [overflow-wrap:anywhere] text-muted-foreground">{name}</dt>
              <dd className="m-0 min-w-0 flex-1">
                <ClampedText text={value} lines={4} className="text-foreground" />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {ask.text !== undefined && (
        <ToolPart label={t('Input')} copyLabel={t('Copy input')} copy={ask.text}>
          <pre className={cn(TOOL_TEXT_CLASS, 'max-h-48 py-1 pr-9 text-foreground')}>{ask.text}</pre>
        </ToolPart>
      )}
    </div>
  )
}

/** Printed text, with the lines a diff in it added and removed on their tints. */
export function PrintedText({ text }: { text: string }) {
  const marks = useMemo(() => diffLines(text), [text])
  if (!marks.size) return text
  const parts: ReactNode[] = []
  let plain: string[] = []
  const flush = (key: number) => {
    if (plain.length) parts.push(<span key={`p${key}`}>{`${plain.join('\n')}\n`}</span>)
    plain = []
  }
  text.split('\n').forEach((line, index) => {
    const mark = marks.get(index)
    if (!mark) {
      plain.push(line)
      return
    }
    flush(index)
    parts.push(
      <span
        key={index}
        data-diff={mark}
        className={cn(
          'block text-foreground',
          mark === 'add'
            ? 'bg-[color-mix(in_srgb,var(--ok)_14%,transparent)]'
            : 'bg-[color-mix(in_srgb,var(--bad)_14%,transparent)]',
        )}
      >
        {line}
      </span>,
    )
  })
  flush(-1)
  return parts
}

/** What a call printed, plain, with its copy button. */
export function ToolPrinted({ text, className }: { text: string; className?: string }) {
  useLanguage()
  return (
    <ToolPart label={t('Output')} copyLabel={t('Copy output')} copy={text}>
      <pre className={cn(TOOL_TEXT_CLASS, 'tool-printed max-h-[260px] py-1 pr-9 text-muted-foreground', className)}>
        <PrintedText text={text} />
      </pre>
    </ToolPart>
  )
}

/** Said in place of what a call printed: it still runs, or printed nothing. */
export function ToolSays({ children }: { children: ReactNode }) {
  return <p className="tool-says m-0 py-1 text-caption text-muted-foreground">{children}</p>
}
