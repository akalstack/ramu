import { Check, TriangleAlert } from '@/icons'
import type { ClaudeCodeBatchResult } from '@ramu/shared/claudeCodePlugins'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'

/**
 * Plain per-login outcome for installing, updating or removing a Claude Code plugin across multiple Claude logins,
 * with a Try again action for only the logins that failed.
 */
export function ClaudeBatchStatus({
  result,
  labelFor,
  busy,
  onRetry,
}: {
  result: ClaudeCodeBatchResult
  labelFor: (accountId: string) => string
  busy?: boolean
  onRetry?: (failedAccounts: string[]) => void
}) {
  useLanguage()
  const failed = result.results.filter((entry) => !entry.ok)
  if (!failed.length && !result.mirrorError) return null
  return (
    <section
      role="alert"
      className="flex flex-col gap-2 rounded-(--radius-s) bg-fill px-3 py-2.5 [box-shadow:inset_0_0_0_1px_var(--line)]"
      aria-label={t('Results by login')}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption font-medium text-foreground">
          {failed.length
            ? t('{failed} of {total} Claude logins failed', {
                failed: failed.length,
                total: result.results.length,
              })
            : t('Could not update other providers')}
        </span>
        {failed.length > 0 && onRetry && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => onRetry(failed.map((entry) => entry.accountId))}
          >
            {t('Try again')}
          </Button>
        )}
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {result.results.map((entry) => (
          <li key={entry.accountId} className="flex items-start gap-2 text-caption">
            {entry.ok ? (
              <Check size={13} className="mt-0.5 flex-none text-ok" aria-hidden />
            ) : (
              <TriangleAlert size={13} className="mt-0.5 flex-none text-bad" aria-hidden />
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-foreground">
                {labelFor(entry.accountId)}{' '}
                <span className={entry.ok ? 'font-normal text-ok' : 'font-normal text-bad'}>
                  {entry.ok ? t('Done') : t('Failed')}
                </span>
              </span>
              {entry.error && <span className="break-words text-muted-foreground">{entry.error}</span>}
            </span>
          </li>
        ))}
        {result.mirrorError && (
          <li className="flex items-start gap-2 text-caption">
            <TriangleAlert size={13} className="mt-0.5 flex-none text-bad" aria-hidden />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-foreground">{t('Other providers')}</span>
              <span className="break-words text-muted-foreground">{result.mirrorError}</span>
            </span>
          </li>
        )}
      </ul>
    </section>
  )
}
