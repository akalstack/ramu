import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight } from '@/icons'
import { Dialog, DialogContent, DialogTitle } from '@/components/dialog'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { errorText } from '../lib/errors'
import { notifyError } from './Notifications'
import { useLanguage } from '../i18n'

/**
 * The window a picture or file opens in: its name and facts on the left, what can be done with it on the right, and the
 * rest for the content. `fill` gives a picture the whole window to move in; other content takes the room it needs.
 */
export function ViewerDialog({
  title,
  facts,
  actions,
  fill = false,
  finalFocus,
  onKeyDown,
  onClose,
  children,
}: {
  title: string
  facts?: string
  actions?: ReactNode
  fill?: boolean
  finalFocus?: () => HTMLElement | boolean
  onKeyDown?: (event: React.KeyboardEvent) => void
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          'flex flex-col gap-0 overflow-hidden p-0 sm:max-w-[none]! [background:var(--raised)] [backdrop-filter:none]',
          fill ? 'h-[92vh] w-[95vw]' : 'max-h-[88vh] w-[min(92vw,_1100px)]',
        )}
        showCloseButton
        finalFocus={finalFocus}
        aria-describedby={undefined}
        onKeyDown={onKeyDown}
      >
        {/* Room at the end for the dialog's own close button. */}
        <div className="flex min-h-12 flex-none items-center gap-3 border-b border-line py-1.5 pr-12 pl-4">
          <DialogTitle className="m-0! min-w-0 truncate text-control! font-medium" title={title}>
            {title}
          </DialogTitle>
          {facts && <span className="flex-none text-caption text-muted-foreground tabular-nums">{facts}</span>}
          <div className="ml-auto flex flex-none items-center gap-1">{actions}</div>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** An action in the viewer's bar. One that says how it went shows a tick for a moment in place of its icon. */
export function ViewerAction({
  icon,
  label,
  run,
  iconOnly = false,
}: {
  icon: ReactNode
  label: string
  /** Shows the label as the button's tip, where a narrow pane has no room for it. */
  iconOnly?: boolean
  /** Resolves false when nothing happened, such as a cancelled save, so no tick shows. */
  run: () => Promise<unknown>
}) {
  useLanguage()
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const press = () => {
    setState('busy')
    run().then(
      (result) => {
        setState(result === false ? 'idle' : 'done')
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setState('idle'), 1400)
      },
      (error) => {
        setState('idle')
        notifyError(errorText(error), label)
      },
    )
  }
  const shown = state === 'done' ? <Check size={14} className="text-ok" /> : icon
  const busy = state === 'busy'
  return iconOnly ? (
    <Button variant="ghost" size="icon-xs" aria-label={label} title={label} disabled={busy} onClick={press}>
      {shown}
    </Button>
  ) : (
    <Button variant="ghost" size="sm" disabled={busy} onClick={press}>
      {shown}
      {label}
    </Button>
  )
}

/** Shared look for buttons inside a viewer's floating bottom toolbar. */
export const VIEWER_TOOL_CLASS =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover'

/** Floating bottom-centre capsule toolbar shared by the image canvas and multi-attachment previews. */
export function ViewerToolbar({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      data-image-chrome
      className={cn(
        'absolute bottom-4 left-1/2 flex w-max -translate-x-1/2 items-center gap-0.5 rounded-(--radius-full) bg-raised p-1 [box-shadow:var(--shadow-float)]',
        className,
      )}
    >
      {children}
    </div>
  )
}

export const ViewerDivider = () => <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />

/**
 * Previous and next side by side, so going back and forth never means crossing the toolbar. The position, when shown,
 * keeps room for its longest number so nothing moves while stepping.
 */
export function ViewerPager({
  navigation,
  position = false,
}: {
  navigation: { index: number; count: number; previousLabel: string; nextLabel: string; onStep: (by: 1 | -1) => void }
  position?: boolean
}) {
  const { index, count } = navigation
  return (
    <>
      <ViewerNavButton
        direction={-1}
        label={navigation.previousLabel}
        disabled={index <= 0}
        onClick={() => navigation.onStep(-1)}
      />
      <ViewerNavButton
        direction={1}
        label={navigation.nextLabel}
        disabled={index >= count - 1}
        onClick={() => navigation.onStep(1)}
      />
      {position && (
        <span
          className="px-1 text-center text-control whitespace-nowrap text-muted-foreground tabular-nums"
          style={{ minWidth: `calc(${String(count).length * 2 + 3}ch + 8px)` }}
        >
          {index + 1} / {count}
        </span>
      )}
    </>
  )
}

/**
 * Previous or next button inside the viewer's bottom toolbar. Stays visible and disabled at the ends so the toolbar
 * width does not shift as you step through items.
 */
export function ViewerNavButton({
  direction,
  label,
  disabled,
  onClick,
}: {
  direction: -1 | 1
  label: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      round
      className={VIEWER_TOOL_CLASS}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {direction < 0 ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
    </Button>
  )
}
