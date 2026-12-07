import { cn } from 'cn'
import { t, useLanguage } from '../i18n'

/** One hint: the keys, then what they do as an English string that is looked up with `t()`. */
export type KeyHint = readonly [keys: readonly string[], label: string]

/** The keys a list answers to, in a quiet line at the foot of the list or pane. */
export function KeyHints({ hints, className }: { hints: readonly KeyHint[]; className?: string }) {
  useLanguage()
  return (
    <footer className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground', className)}>
      {hints.map(([keys, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          {keys.map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
          {t(label)}
        </span>
      ))}
    </footer>
  )
}
