import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Check, Copy } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ClampedText } from '@/components/clamped-text'
import {
  ASKED_LINES,
  diffLines,
  failureText,
  lineCount,
  PRINTED_LINES,
  showAllLabel,
  toolPreview,
  type ToolAsk,
} from '@ramu/shared/chat/toolLog'
import { errorText } from '../lib/errors'
import {
  commandSections,
  fieldLanguage,
  MAX_TOOL_COLOR,
  textLanguage,
  type CodeSection,
} from '@ramu/shared/chat/toolLanguage'
import { useColorizedLines } from '../editor/colorize'
import { t, useLanguage } from '../i18n'

/**
 * Text of a tool as it was printed, with a tab as wide as the colours draw it. Its end keeps room for the copy button of
 * its `ToolPart`, so a line scrolled to its end stands clear of it.
 */
export const TOOL_TEXT_CLASS =
  'm-0 overflow-auto pr-12 scroll-fade-y whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-mono text-caption [tab-size:4]'

/** The desktop has room for more of each part than the phone. */
const ROOM = 2

/**
 * A part's text: its first lines, then one control for the rest, which opens in place and scrolls. Code and lists keep
 * their lines and scroll sideways as one piece; sentences wrap. `start` is shown first in place of the text's own start.
 */
function CutText({
  text,
  limit,
  start,
  prose,
  className,
  children,
}: {
  text: string
  limit: number
  start?: string
  /** False for a command or other code, which never wraps; otherwise read from the text. */
  prose?: false
  className?: string
  children: (text: string) => ReactNode
}) {
  useLanguage()
  const [whole, setWhole] = useState(false)
  const preview = useMemo(() => {
    const cut = toolPreview(start ?? text, limit * ROOM, lineCount(text), prose)
    return start === undefined ? cut : { ...cut, cut: cut.text.trim() !== text.trim() }
  }, [text, limit, start, prose])
  return (
    <>
      <pre
        className={cn(
          TOOL_TEXT_CLASS,
          !preview.prose && 'whitespace-pre [overflow-wrap:normal]',
          whole ? 'max-h-[420px]' : 'overflow-y-hidden',
          className,
        )}
      >
        {children(whole ? text : preview.text)}
      </pre>
      {preview.cut && (
        <Button
          variant="ghost"
          size="xs"
          className="mb-1 ml-1 font-normal text-muted-foreground"
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
        >
          {whole ? t('Show less') : showAllLabel(preview, t)}
        </Button>
      )}
    </>
  )
}

/**
 * The copy button's corner over a part's first line. Lines scroll sideways beneath it, so it is drawn on the part's own
 * surface, opaque even over a theme's picture, and a line fades out just before it. It ends above the 7px and left of the
 * 9px where the scrollbars run, and only its button takes the pointer: a bar whose end something covers is hidden.
 */
const COPY_CORNER_CLASS =
  'pointer-events-none absolute top-0 right-0 flex h-[calc(7px+1lh)] rounded-tr-[inherit] bg-(--surface) bg-[linear-gradient(var(--part-fill,transparent),var(--part-fill,transparent))] pt-px pr-2.5 text-caption before:absolute before:inset-y-0 before:right-full before:w-3 before:[background:inherit] before:[mask-image:linear-gradient(to_right,transparent,black)]'

/**
 * Text with its own copy button in the corner, shown on hover and keyboard focus. `label` names the part for a screen
 * reader; nothing on screen does. A part with a fill of its own names it in `--part-fill`.
 */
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
    <div role="group" aria-label={label} className={cn('group/part relative min-w-0', className)}>
      {children}
      {copy && (
        <span
          className={cn(
            COPY_CORNER_CLASS,
            !copied &&
              'opacity-0 group-hover/part:opacity-100 group-has-focus-visible/part:opacity-100 [@media(hover:none)]:opacity-100',
          )}
        >
          <Button
            variant="ghost"
            size="icon-xs"
            className="pointer-events-auto h-full max-h-6 min-h-0 text-muted-foreground"
            aria-label={copied ? t('Copied') : copyLabel}
            title={copied ? t('Copied') : copyLabel}
            onClick={() => void run()}
          >
            {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          </Button>
        </span>
      )}
    </div>
  )
}

function ColoredSection({ text, language }: { text: string; language: string }) {
  const lines = useColorizedLines(text, language)
  if (!lines) return text
  // Monaco's colorizer escapes the source and returns only its own token spans. It writes spaces that never break, which
  // would wrap the line elsewhere once coloured and be copied in place of the real ones.
  const html = lines.join('\n').replace(/\u00a0|&nbsp;|&#(?:160|xa0);/gi, ' ')
  return <span className="monaco-colorized" dangerouslySetInnerHTML={{ __html: html }} />
}

/** A tool's text in the colours of its language: plain at first and where it has none, on the same lines either way. */
export function ToolCode({ text, language }: { text: string; language?: string }) {
  const sections = useMemo<CodeSection[]>(
    () => (text.length > MAX_TOOL_COLOR ? [] : language === 'sh' ? commandSections(text) : [{ text, language }]),
    [text, language],
  )
  if (!sections.some((section) => section.language)) return text
  return sections.map((section, index) => (
    <Fragment key={index}>
      {index > 0 && '\n'}
      {section.language ? <ColoredSection text={section.text} language={section.language} /> : section.text}
    </Fragment>
  ))
}

/** A command as it ran, with the prompt before it. `boxed` where no card is around it. */
export function CommandBox({
  command,
  boxed = false,
  className,
}: {
  command: string
  boxed?: boolean
  className?: string
}) {
  useLanguage()
  return (
    <ToolPart
      label={t('Input')}
      copyLabel={t('Copy command')}
      copy={command}
      className={cn(boxed && 'rounded-(--radius-s) border border-border', className)}
    >
      <span
        aria-hidden="true"
        className="absolute top-[7px] left-2.5 font-mono text-caption text-muted-foreground/70 select-none"
      >
        $
      </span>
      <CutText text={command} limit={ASKED_LINES} prose={false} className="ml-6 py-[7px] text-foreground">
        {(shown) => <ToolCode text={shown} language="sh" />}
      </CutText>
    </ToolPart>
  )
}

/** What a call was given: its command, an object as named fields, anything else as the text it was. */
export function ToolAsked({
  ask,
  tool = '',
  boxed,
  className,
}: {
  ask: ToolAsk
  /** The tool's name, which may say what language its code is in. */
  tool?: string
  boxed?: boolean
  className?: string
}) {
  useLanguage()
  const fields = useMemo(
    () => ask.fields.map((field) => ({ ...field, language: fieldLanguage(field, ask.fields, tool) })),
    [ask.fields, tool],
  )
  const language = useMemo(() => (ask.text === undefined ? undefined : textLanguage(ask.text, tool)), [ask.text, tool])
  return (
    <div className={cn('tool-input flex min-w-0 flex-col', boxed && 'gap-2', className)}>
      {ask.command !== undefined && <CommandBox command={ask.command} boxed={boxed} />}
      {fields.length > 0 && (
        <dl
          aria-label={ask.command === undefined ? t('Input') : undefined}
          className={cn(
            'm-0 max-h-64 space-y-1 overflow-auto scroll-fade-y text-caption',
            !boxed && 'px-2.5 py-[7px]',
            !boxed && ask.command !== undefined && 'border-t border-border',
          )}
        >
          {fields.map(({ name, value, language }) => (
            <div key={name} className="flex gap-3">
              <dt className="w-24 flex-none [overflow-wrap:anywhere] text-muted-foreground">{name}</dt>
              <dd className="m-0 min-w-0 flex-1">
                <ClampedText
                  text={value}
                  lines={4}
                  className={cn('text-foreground', language && 'font-mono [tab-size:4]')}
                >
                  {language && <ToolCode text={value} language={language} />}
                </ClampedText>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {ask.text !== undefined && (
        <ToolPart label={t('Input')} copyLabel={t('Copy input')} copy={ask.source ?? ask.text}>
          <CutText
            text={ask.text}
            limit={ASKED_LINES}
            prose={language ? false : undefined}
            className={cn('text-foreground', boxed ? 'py-1' : 'py-[7px] pl-2.5')}
          >
            {(shown) => <ToolCode text={shown} language={language} />}
          </CutText>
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

/** What a call printed, plain but for JSON and diffs, with its copy button. A failure shows how it ended first; the row says it failed. */
export function ToolPrinted({
  text,
  failed = false,
  className,
}: {
  text: string
  failed?: boolean
  className?: string
}) {
  useLanguage()
  const language = useMemo(() => (failed ? undefined : textLanguage(text)), [failed, text])
  return (
    <ToolPart label={t('Output')} copyLabel={t('Copy output')} copy={text}>
      <CutText
        text={text}
        limit={PRINTED_LINES}
        prose={language ? false : undefined}
        start={failed ? failureText(text, PRINTED_LINES * ROOM) : undefined}
        className={cn('tool-printed py-[7px] pl-2.5 text-muted-foreground', className)}
      >
        {(shown) => (language ? <ToolCode text={shown} language={language} /> : <PrintedText text={shown} />)}
      </CutText>
    </ToolPart>
  )
}

/** Said in place of what a call printed: it still runs, or printed nothing. */
export function ToolSays({ children }: { children: ReactNode }) {
  return <p className="tool-says m-0 px-2.5 py-[7px] text-caption text-muted-foreground">{children}</p>
}
