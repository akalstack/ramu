import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/dialog'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import type { LoginMethod } from '@ramu/shared/providers/providers'
import { t } from '../i18n'

const WAYS: { method?: LoginMethod; title: string; help: string }[] = [
  {
    title: 'In your browser',
    help: 'Nothing to install. A free account runs the Auto model.',
  },
  {
    method: 'grok-command',
    title: 'With the grok command',
    help: 'Ramu asks before commands and edits. Opens a terminal that runs grok login; needs Grok Build 2 or newer on the host.',
  },
]

/** How a Grok Build login signs in, which also decides how its threads connect. */
export function GrokBuildSignIn({
  current,
  onSubmit,
  onClose,
}: {
  /** The login uses the `grok` command now. */
  current?: LoginMethod
  onSubmit: (method: LoginMethod | undefined) => void
  onClose: () => void
}) {
  const [method, setMethod] = useState<LoginMethod | undefined>(current)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('Sign in to Grok Build')}</DialogTitle>
          <DialogDescription>
            {t('Choose how this account signs in. You can switch later by signing in again.')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1" role="radiogroup" aria-label={t('Sign-in method')}>
          {WAYS.map((way) => (
            <RowButton
              key={way.title}
              size="lg"
              stacked
              role="radio"
              aria-checked={method === way.method}
              aria-pressed={method === way.method}
              className="rounded-(--radius-m) px-3 py-2.5"
              onClick={() => setMethod(way.method)}
            >
              <span className="text-body font-medium">{t(way.title)}</span>
              <span className="text-caption text-muted-foreground">{t(way.help)}</span>
            </RowButton>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button onClick={() => onSubmit(method)}>{t('Sign in')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
