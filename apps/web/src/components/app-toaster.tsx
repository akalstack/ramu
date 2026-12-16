import { Info, TriangleAlert } from '@/icons'
import { StatusGlyph } from './status-glyph'
import { useLayoutEffect, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from './desktop-button'
import { t } from '../i18n'
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastPortal,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  toast,
  useToastManager,
} from '@/components/ui/toast'

/** What Ramu attaches to a toast: an icon of its own (a provider logo, say) and a hook for when the user dismisses it. */
export type AppToastData = {
  icon?: ReactNode
  onDismiss?: () => void
  /** A quieter second choice beside the action, such as picking which updates to install. */
  secondary?: { label: string; onClick: () => void }
  /** Opens what the toast is about (a thread, a pull request); it shows as an Open chip beside the title. */
  open?: () => void
  /** How far work in progress has got, from 0 to 1; a 4px track under the title shows it. */
  progress?: number
}

/** The app-wide toast manager (shadcn's). Add, update, close and promise toasts from anywhere. */
export const notify = toast

// Results and work in progress use the status glyphs; a warning or a note keeps its own sign.
const TYPE_ICON: Record<string, ReactNode> = {
  success: <StatusGlyph status="done" size={16} label={null} />,
  info: <Info />,
  warning: <TriangleAlert className="text-[var(--need)]" />,
  error: <StatusGlyph status="failed" size={16} label={null} />,
  loading: <StatusGlyph status="running" size={16} label={null} />,
}

/** The toasts an open panel already lists, to close; one still in progress (an update installing) stays. */
export function listedToasts(
  toasts: readonly { id: string; type?: string; transitionStatus?: 'starting' | 'ending' }[],
  listed: ReadonlySet<string>,
): string[] {
  return toasts
    .filter((item) => listed.has(item.id) && item.type !== 'loading' && item.transitionStatus !== 'ending')
    .map((item) => item.id)
}

function AppToastList({ closeLabel, listed }: { closeLabel: string; listed: ReadonlySet<string> }) {
  const { toasts, close } = useToastManager()
  // Before paint, so a listed toast never lands on the panel that shows it.
  useLayoutEffect(() => {
    for (const id of listedToasts(toasts, listed)) close(id)
  }, [toasts, listed, close])
  return toasts.map((item) => {
    const data = item.data as AppToastData | undefined
    const icon = data?.icon ?? (item.type ? TYPE_ICON[item.type] : null)
    return (
      <Toast key={item.id} toast={item}>
        <ToastContent>
          {icon && (
            <span
              data-slot="toast-icon"
              className="shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
            >
              {icon}
            </span>
          )}
          {/* Actions sit under the text, so a long title or description keeps the toast's width instead of a narrow column. */}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {data?.open ? (
              <div className="flex min-w-0 items-start gap-2">
                <ToastTitle className="min-w-0 flex-1" />
                <Button
                  variant="ghost"
                  size="sm"
                  className="flex-none shadow-[inset_0_0_0_1px_var(--line-2)]"
                  onClick={data.open}
                >
                  {t('Open')}
                </Button>
              </div>
            ) : (
              <ToastTitle />
            )}
            {data?.progress !== undefined && (
              <span
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(data.progress * 100)}
                className="my-0.5 block h-1 overflow-hidden rounded-full bg-(--line)"
              >
                <span
                  className="block h-full rounded-full bg-muted-foreground"
                  style={{ width: `${Math.min(100, Math.max(0, data.progress * 100))}%` }}
                />
              </span>
            )}
            <ToastDescription />
            {(data?.secondary || item.actionProps) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <ToastAction render={<Button size="sm" />} />
                {data?.secondary && (
                  <Button variant="ghost" size="sm" onClick={data.secondary.onClick}>
                    {data.secondary.label}
                  </Button>
                )}
              </div>
            )}
          </div>
          {/* Only a click here counts as the user dismissing it; timeouts and programmatic closes don't call onDismiss. */}
          <ToastClose
            render={<Button variant="ghost" size="icon-sm" aria-label={closeLabel} />}
            aria-label={closeLabel}
            className="self-start"
            onClick={() => data?.onDismiss?.()}
          />
        </ToastContent>
      </Toast>
    )
  })
}

/** At most this many toasts show at once (docs/contributing/ui.md); newer ones wait their turn rather than pile up. */
const TOAST_LIMIT = 2

/**
 * shadcn's Toaster, composed for Ramu: bottom-right above the status bar, at most `TOAST_LIMIT` at once, with per-toast
 * icons, an Open chip for toasts about something (`data.open`) and dismiss hooks.
 */
export function AppToaster({
  label,
  closeLabel,
  clearBottom,
  listed,
}: {
  label: string
  closeLabel: string
  /** Pixels above the bottom edge an open status-bar popover covers; toasts stack above it so neither hides the other. */
  clearBottom: number | null
  /** Toast ids an open panel already lists; they close rather than show the same item twice. */
  listed: ReadonlySet<string>
}) {
  const bottom = clearBottom === null ? 36 : clearBottom + 8
  return (
    <ToastProvider toastManager={toast} limit={TOAST_LIMIT}>
      <ToastPortal>
        <ToastViewport
          aria-label={label}
          className={cn('app-toast-viewport left-auto right-3 w-[min(380px,_calc(100vw_-_24px))] z-1250')}
          style={{ bottom }}
        >
          <AppToastList closeLabel={closeLabel} listed={listed} />
        </ToastViewport>
      </ToastPortal>
    </ToastProvider>
  )
}
