import { useState } from 'react'
import { FORGE_NAMES, outsideRepository, pullRequestRef } from '@ramu/shared/pullRequests'
import { forgeRepoOf } from '@ramu/shared/forgeLinks'
import { forgeBrand } from '@ramu/shared/brands'
import { forgeUnavailableKey, readErrorKey } from '@ramu/shared/pullRequestAccess'
import type { PullRequestOpening } from '@ramu/shared/pullRequestOpening'
import type { ForgeService } from '@ramu/shared/types'
import { cn } from 'cn'
import { GitPullRequest, RefreshCw, TriangleAlert } from '@/icons'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { DETAIL_COLUMN_CLASS, DetailHeader, ServiceLink } from '@/components/page-header'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { t } from '../i18n'
import { errorText } from '../workspace/TaskPane'
import { RawError } from './PullRequestNotice'

/**
 * A pull request's page before it can show one: loading, with the header it will have, or why there is nothing to
 * show. "Not found" is only what the service itself answered.
 */
export function PullRequestOpeningPage({
  view,
  opening,
  service,
  onRetry,
}: {
  view: { repoId: string; url: string; number: number; title: string }
  opening: Exclude<PullRequestOpening, { kind: 'shown' }>
  service: ForgeService
  onRetry: () => Promise<unknown>
}) {
  // Asked again by the person, an answer already here stays until the next one, with the button saying it is read.
  const [retrying, setRetrying] = useState(false)
  if (opening.kind === 'loading') {
    const repo = forgeRepoOf(view.url)?.repo ?? outsideRepository(view.repoId)
    return (
      <OverlayScrollArea className="flex-1 min-h-0">
        <div className={cn(DETAIL_COLUMN_CLASS, 'mx-auto max-w-[860px] gap-3.5')} aria-busy="true">
          <DetailHeader
            lead={
              <>
                <span className="flex flex-none" title={FORGE_NAMES[service]}>
                  <BrandIcon brand={forgeBrand(service)} size={12} />
                </span>
                {repo && <span className="min-w-0 truncate">{repo}</span>}
              </>
            }
            actions={<ServiceLink href={view.url} label={t('Open on {0}', { '0': FORGE_NAMES[service] })} />}
            title={
              <>
                {view.title || t('Pull request')}{' '}
                {view.number > 0 && (
                  <span className="font-normal text-(--text-3)">{pullRequestRef(service, view.number)}</span>
                )}
              </>
            }
          />
          <LoadingLine />
        </div>
      </OverlayScrollArea>
    )
  }
  const failure = opening.kind === 'failed' ? errorText(opening.failure) : null
  const title = opening.kind === 'missing' ? t('Pull request not found') : t('This pull request could not be read')
  const text =
    opening.kind === 'missing'
      ? t('This pull request was not found with this account.')
      : opening.kind === 'unavailable'
        ? t(forgeUnavailableKey(opening.availability, service))
        : t(readErrorKey(opening.failure), { '0': FORGE_NAMES[service] })
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon">{opening.kind === 'missing' ? <GitPullRequest /> : <TriangleAlert />}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="max-w-md">
        <Button
          variant="secondary"
          disabled={retrying}
          onClick={() => {
            setRetrying(true)
            void onRetry().finally(() => setRetrying(false))
          }}
        >
          <RefreshCw size={13} />
          {t('Try again')}
        </Button>
        {failure && <RawError>{failure}</RawError>}
      </EmptyContent>
    </Empty>
  )
}
