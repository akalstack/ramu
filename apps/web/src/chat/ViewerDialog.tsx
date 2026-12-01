import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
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
}: {
  icon: ReactNode
  label: string
  /** Resolves false when nothing happened, such as a cancelled save, so no tick shows. */
  run: () => Promise<unknown>
}) {
  useLanguage()
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={state === 'busy'}
      onClick={() => {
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
      }}
    >
      {state === 'done' ? <Check size={14} className="text-ok" /> : icon}
      {label}
    </Button>
  )
}
