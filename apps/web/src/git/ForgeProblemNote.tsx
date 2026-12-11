import { useState } from 'react'
import { ExternalLink, RefreshCw, ShieldAlert } from '@/icons'
import { Button } from '@/components/desktop-button'
import { InlineNote } from '@/components/inline-note'
import { FORGE_FEATURE_TEXT, forgeProblemText, forgeTokenPage } from '@ramu/shared/forgeScopes'
import type { ForgeProblem } from '@ramu/shared/types'
import { t } from '../i18n'
import { invoke as openOnThisComputer } from '../ipc'

/**
 * Why a list is short or empty, shown above it: the permission the token lacks with what it breaks and where to make a
 * new token, or a read that failed with Retry. `recent` says the people shown come from the repository's latest pull
 * requests instead.
 */
export function ForgeProblemNote({
  problem,
  recent = false,
  onRetry,
  className = 'mx-1 mt-1',
}: {
  problem: ForgeProblem | null
  recent?: boolean
  /** Reads again past the host's cache; without it a failed read has no Retry. */
  onRetry?: () => Promise<unknown>
  className?: string
}) {
  const [retrying, setRetrying] = useState(false)
  if (!problem && !recent) return null
  const retry = async () => {
    setRetrying(true)
    // A failed retry leaves the note as it was, so Retry can be pressed again.
    await onRetry?.().catch(() => undefined)
    setRetrying(false)
  }
  const recentLine = recent && (
    <span className="block text-muted-foreground">{t('Showing people from recent pull requests.')}</span>
  )
  if (!problem) return <InlineNote className={className}>{recentLine}</InlineNote>
  const text = forgeProblemText(problem)
  if (problem.kind === 'unavailable')
    return (
      <InlineNote
        className={className}
        actions={
          onRetry && (
            <Button variant="ghost" size="xs" disabled={retrying} onClick={() => void retry()}>
              <RefreshCw data-icon="inline-start" className={retrying ? 'animate-spin' : undefined} />
              {t('Retry')}
            </Button>
          )
        }
      >
        {t(text.title, text.values)}
        {recentLine}
      </InlineNote>
    )
  const page = forgeTokenPage(problem.host, problem.origin)
  return (
    <InlineNote
      className={`${className} items-start`}
      icon={<ShieldAlert />}
      actions={
        page && (
          <Button variant="ghost" size="xs" onClick={() => void openOnThisComputer('app.openExternal', page)}>
            {t('New token')}
            <ExternalLink data-icon="inline-end" />
          </Button>
        )
      }
    >
      <span className="block text-foreground">{t(text.title, text.values)}</span>
      <span className="block">
        {t('Needed for: {what}. Make a token with it, then replace this one in Settings → Git.', {
          what: t(FORGE_FEATURE_TEXT[problem.what]),
        })}
      </span>
      {recentLine}
    </InlineNote>
  )
}
