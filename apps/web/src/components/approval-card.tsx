import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from 'cn'
import { CornerDownLeft } from '@/icons'
import { Button } from './desktop-button'
import { PRIMARY_ACTION_CLASS } from './button-classes'
import { StatusGlyph } from './status-glyph'
import { t, useLanguage } from '../i18n'

/**
 * The one approval, the same in the thread and in Needs you: the question,
 * the command in mono, one sentence of why, then Allow once · Always in this thread · Deny, each with a key.
 *
 * ```tsx
 * <ApprovalCard
 *   question="Run a database migration?"   // plain question, with the status glyph before it
 *   where="MacBook · outside Auto access"   // optional, right of the question: host and why it asks
 *   command="pnpm --filter server db:migrate" // optional, mono
 *   why="Changes the local dev database."    // optional, one sentence
 *   onAllow={() => reply('once')}
 *   onAlways={() => reply('thread')}         // omit when the request can only be allowed once
 *   onDeny={() => reply('deny')}
 *   shortcuts                                // Enter, A and Esc answer it; give it to one card at a time
 * />
 * ```
 *
 * `allowLabel`/`denyLabel` rename the actions for requests that are not a plain allow (Create project, Not now).
 * `children` holds what a request needs beside the command (an outward action's content, facts, details), `extra`
 * more actions after Deny, and `footer` a status or an error. `allowDisabled` keeps Allow (and Enter) off until the
 * person has checked something, such as sensitive data. Typing a reply in the message box instead declines and
 * redirects the agent; the thread view does that, and this card says so.
 *
 * Keys work while focus is in the card, or anywhere outside a text field or dialog when `shortcuts` is set. `keys`
 * rebinds them where a page has its own (Needs you answers with A and D); `always: null` leaves Always without a key.
 * Nothing here animates, since the keys answer it.
 */
export function ApprovalCard({
  question,
  where,
  command,
  why,
  children,
  onAllow,
  onAlways,
  onDeny,
  allowLabel,
  alwaysLabel,
  denyLabel,
  allowDisabled = false,
  allowTitle,
  busy = false,
  shortcuts = false,
  hint = true,
  extra,
  footer,
  className,
  keys = DEFAULT_KEYS,
  ...rest
}: {
  question: ReactNode
  where?: ReactNode
  command?: string
  why?: ReactNode
  children?: ReactNode
  onAllow: () => void
  onAlways?: () => void
  onDeny: () => void
  allowLabel?: string
  alwaysLabel?: string
  denyLabel?: string
  allowDisabled?: boolean
  allowTitle?: string
  busy?: boolean
  shortcuts?: boolean
  /** Says that a typed reply declines and redirects; off where there is no message box. */
  hint?: boolean
  extra?: ReactNode
  footer?: ReactNode
  className?: string
  keys?: ApprovalKeys
} & Omit<React.HTMLAttributes<HTMLElement>, 'children'>) {
  useLanguage()
  const root = useRef<HTMLElement>(null)
  const actions = useRef({ onAllow, onAlways, onDeny, allowDisabled, busy, keys })
  actions.current = { onAllow, onAlways, onDeny, allowDisabled, busy, keys }
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const card = root.current
      if (!card || event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target instanceof Element ? event.target : null
      const inside = !!target && card.contains(target)
      if (!inside) {
        if (!shortcuts || !takesKeys(card)) return
        if (target && (editable(target) || target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]'))) return
      } else if (target && editable(target)) return
      const { onAllow, onAlways, onDeny, allowDisabled, busy, keys: bound } = actions.current
      if (busy) return
      const key = event.key.toLowerCase()
      if (key === bound.allow && !event.shiftKey) {
        // Enter on a focused button presses that button; only the card's own default is allow.
        if (key === 'enter' && inside && target?.closest('button')) return
        if (allowDisabled) return
        event.preventDefault()
        onAllow()
      } else if (bound.always && key === bound.always && !event.shiftKey && onAlways) {
        event.preventDefault()
        onAlways()
      } else if (key === bound.deny) {
        event.preventDefault()
        onDeny()
      }
    }
    if (shortcuts) claim(root)
    window.addEventListener('keydown', handler)
    return () => {
      window.removeEventListener('keydown', handler)
      release(root)
    }
  }, [shortcuts])
  return (
    <section
      ref={root}
      tabIndex={-1}
      aria-label={typeof question === 'string' ? question : undefined}
      className={cn(
        'approval-card flex min-w-0 flex-col gap-2.5 rounded-(--radius-m) bg-raised p-[12px_14px] outline-none',
        'shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--need)_45%,transparent)]',
        className,
      )}
      {...rest}
    >
      <header className="flex min-w-0 items-center gap-2">
        <StatusGlyph status="needs-you" label={null} />
        <h3 className="m-0 min-w-0 flex-1 text-body font-semibold text-foreground [overflow-wrap:anywhere]">
          {question}
        </h3>
        {where && (
          <span className="min-w-0 max-w-[45%] shrink truncate text-caption text-muted-foreground">{where}</span>
        )}
      </header>
      {command && (
        <pre className="m-0 max-h-[160px] overflow-auto rounded-(--radius-s) bg-(--code-bg) p-[8px_10px] font-mono text-[length:var(--font-caption)] leading-[1.5] whitespace-pre-wrap text-foreground shadow-[inset_0_0_0_1px_var(--line)] [overflow-wrap:anywhere] select-text">
          {command}
        </pre>
      )}
      {why && <p className="m-0 text-control text-muted-foreground [overflow-wrap:anywhere]">{why}</p>}
      {children && <div className="min-w-0">{children}</div>}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Button
          variant="default"
          className={cn(PRIMARY_ACTION_CLASS, 'gap-1.5')}
          disabled={busy || allowDisabled}
          title={allowTitle}
          onClick={onAllow}
        >
          {allowLabel ?? t('Allow once')}
          <Key primary>{keyLabel(keys.allow)}</Key>
        </Button>
        {onAlways && (
          <Button variant="secondary" className="gap-1.5" disabled={busy} onClick={onAlways}>
            {alwaysLabel ?? t('Always in this thread')}
            {keys.always && <Key>{keyLabel(keys.always)}</Key>}
          </Button>
        )}
        <Button variant="ghost" className="gap-1.5" disabled={busy} onClick={onDeny}>
          {denyLabel ?? t('Deny')}
          <Key>{keyLabel(keys.deny)}</Key>
        </Button>
        {extra}
        {hint && (
          <span className="ml-auto min-w-0 truncate pl-2 text-caption text-(--text-3)">
            {t('or type below to tell it something else')}
          </span>
        )}
      </div>
      {footer && <div className="min-w-0">{footer}</div>}
    </section>
  )
}

/** The keys that answer a card, as `KeyboardEvent.key` in lower case. */
export interface ApprovalKeys {
  allow: string
  always: string | null
  deny: string
}

const DEFAULT_KEYS: ApprovalKeys = { allow: 'enter', always: 'a', deny: 'escape' }

// The ↵ glyph sits off-centre in most fonts, so Enter is drawn as an icon.
const keyLabel = (key: string) =>
  key === 'enter' ? <CornerDownLeft size={11} strokeWidth={2} /> : key === 'escape' ? 'esc' : key.toUpperCase()

function Key({ children, primary = false }: { children: ReactNode; primary?: boolean }) {
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        'inline-grid h-[18px] min-w-[18px] place-items-center rounded-(--radius-xs) px-1 font-sans text-[length:10.5px] leading-none font-medium',
        primary
          ? 'bg-transparent! text-current! shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_40%,transparent)]'
          : 'text-(--text-3)! shadow-[inset_0_0_0_1px_var(--line-2)]',
      )}
    >
      {children}
    </kbd>
  )
}

const editable = (element: Element) =>
  !!element.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .monaco-editor, .xterm')

/** Cards that asked for the keys, newest last: only the newest answers them, so two approvals never both take Enter. */
const claims: { current: HTMLElement | null }[] = []
function claim(ref: { current: HTMLElement | null }) {
  release(ref)
  claims.push(ref)
}
function release(ref: { current: HTMLElement | null }) {
  const index = claims.indexOf(ref)
  if (index >= 0) claims.splice(index, 1)
}
const takesKeys = (card: HTMLElement) =>
  claims.at(-1)?.current === card && card.isConnected && card.getClientRects().length > 0
