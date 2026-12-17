import type { GitCommit } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { t } from '../i18n'
import { timeAgo } from '../Menu'
import { commitRefs, refLabel } from './commitRefs'

/** The branch's recent history; picking a commit shows what it changed. */
export function CommitList({
  commits,
  branch,
  loading,
  onPick,
}: {
  commits: GitCommit[]
  branch: string | null
  loading: boolean
  onPick: (commit: GitCommit) => void
}) {
  if (loading) return <LoadingLine className="flex-1" />
  if (!commits.length) return <p className="m-0 p-4 text-caption text-muted-foreground">{t('No commits yet.')}</p>
  return (
    <OverlayScrollArea className="min-h-0 flex-1" contentClassName="px-2 py-1">
      <ul className="m-0 list-none p-0" aria-label={t('Commits')}>
        {commits.map((commit) => {
          const refs = commitRefs(commit.refs, branch)
          return (
            <li key={commit.oid}>
              <Button
                variant="tree"
                className="h-8 w-full justify-start gap-2 px-2"
                title={`${commit.subject}\n${commit.author} · ${commit.shortOid} · ${new Date(commit.timestamp).toLocaleString()}${commit.refs ? `\n${commit.refs}` : ''}`}
                onClick={() => onPick(commit)}
              >
                <span
                  aria-hidden="true"
                  className={`size-2 flex-none rounded-full ${commit.incoming ? 'bg-ok' : commit.outgoing ? 'bg-brand' : 'bg-muted-foreground'}`}
                />
                <span className="min-w-0 truncate text-foreground">{commit.subject}</span>
                {commit.outgoing && <span className="sr-only">{t('Not pushed yet')}</span>}
                {commit.incoming && <span className="sr-only">{t('Not pulled yet')}</span>}
                {refs[0] && (
                  <span className="max-w-[120px] min-w-10 flex-[0_4_auto] truncate rounded-full bg-fill px-1.5 text-caption text-muted-foreground">
                    {refLabel(refs[0], branch)}
                  </span>
                )}
                <span className="ml-auto flex-none text-caption text-muted-foreground tabular-nums">
                  {timeAgo(commit.timestamp)}
                </span>
              </Button>
            </li>
          )
        })}
      </ul>
    </OverlayScrollArea>
  )
}
