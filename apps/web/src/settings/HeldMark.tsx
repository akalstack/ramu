import { LocalInlineAction } from '@/components/inline-action'
import { t, useLanguage } from '../i18n'
import type { SettingsScope } from './SettingsScope'

/**
 * Beside a setting changed for an offline host: the change waits on this device until that host connects, and Discard
 * drops it so the host keeps what it has.
 */
export function HeldMark({ path, scope }: { path: string; scope: SettingsScope }) {
  useLanguage()
  if (!scope.held(path) || !scope.lastKnown) return null
  return (
    <span className="ml-1.5 inline-flex items-center gap-1.5 align-middle text-caption font-normal text-muted-foreground">
      <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-(--need)" />
      <span>{t('Will apply when {0} connects', { 0: scope.lastKnown.name })}</span>
      <LocalInlineAction tone="muted" onClick={() => scope.discard(path)}>
        {t('Discard')}
      </LocalInlineAction>
    </span>
  )
}
