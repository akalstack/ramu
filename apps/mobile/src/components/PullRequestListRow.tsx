import { forgeBrand } from '@ramu/shared/brands'
import {
  FORGE_NAMES,
  PULL_REQUEST_STAGE_LABEL,
  pullRequestRef,
  type MergedPullRequestRow,
  pullRequestWaitingDetail,
} from '@ramu/shared/pullRequests'
import { font, useTheme } from '../theme'
import { ago, useSay } from '../i18n'
import { T } from './ui'
import { ListRow } from './ListRow'
import { BrandIcon } from './Logos'
import { PullRequestGlyph } from './PullRequestParts'
import { checksAside, diffCount, pullRequestRepoLabel, pullRequestRowWord } from '../runtime/pullRequestList'

/** Where the row's text starts after its 36pt glyph tile, so dividers start at the text as the other lists do. */
export const PULL_REQUEST_ROW_TEXT_INSET = 16 + 36 + 12

/**
 * One pull request in the list, in the phone's 60pt row: its shape tinted by its stage, the title with when it last
 * changed, then the stage in its colour (or the review asked of you), failing or running checks in words when the stage
 * is about something else, the service's mark before the repository and number, its host when there are several and its
 * size, a big one in thousands. A tap opens it; a long press opens its detail sheet with the rest.
 */
export function PullRequestListRow({
  row,
  hostName,
  elsewhere,
  selected,
  onOpen,
  onMenu,
}: {
  row: MergedPullRequestRow
  /** The host it opens on, named when the list spans several hosts. */
  hostName?: string
  /** How many other hosts have the same repository. */
  elsewhere: number
  /** The pull request open beside the list on a wide window. */
  selected?: boolean
  onOpen: () => void
  onMenu: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const { pr } = row
  const thread = row.threads.at(-1)
  const lead = pullRequestRowWord(row)
  const waiting = pullRequestWaitingDetail(row.stage, pr.waiting, say)
  // On whom it waits says more than the stage's own word, unless the wait is on the person.
  const word = lead.word === 'Review asked' ? say(lead.word) : (waiting ?? say(lead.word))
  const where = [
    `${pullRequestRepoLabel(row)} ${pullRequestRef(row.service, pr.number)}`,
    hostName ? `${hostName}${elsewhere ? ` +${elsewhere}` : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const sized = pr.additions !== undefined && pr.deletions !== undefined
  const checks = checksAside(row) ? (pr.checks === 'failure' ? 'failure' : 'pending') : null
  return (
    <ListRow
      lead={<PullRequestGlyph pr={pr} stage={row.stage} size={18} color={c[lead.tone]} />}
      title={pr.title}
      word={word}
      wordTone={lead.tone}
      reason={
        <>
          {checks ? (
            <T size={font.rowSecondary} tone={checks === 'failure' ? 'bad' : 'run'}>
              {`· ${say(checks === 'failure' ? 'Checks failing' : 'Checks running')} `}
            </T>
          ) : null}
          {'· '}
          <BrandIcon brand={forgeBrand(row.service)} size={12} />
          {` ${where}`}
          {sized ? (
            <>
              {' · '}
              <T size={font.rowSecondary} tone="ok">{`+${diffCount(pr.additions!)}`}</T>{' '}
              <T size={font.rowSecondary} tone="bad">{`−${diffCount(pr.deletions!)}`}</T>
            </>
          ) : null}
        </>
      }
      meta={ago(pr.updatedAt)}
      selected={selected}
      accessibilityLabel={[
        say('Pull request #{0}: {1}', { 0: pr.number, 1: pr.title }),
        pullRequestRepoLabel(row),
        FORGE_NAMES[row.service],
        waiting ?? say(PULL_REQUEST_STAGE_LABEL[row.stage]),
        checks ? say(checks === 'failure' ? 'Checks failing' : 'Checks running') : null,
        hostName ? say('On {0}', { 0: hostName }) : null,
        thread ? say('In {0}', { 0: thread.title }) : null,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={say('Long press for more actions')}
      accessibilityState={selected ? { selected: true } : undefined}
      onPress={onOpen}
      onLongPress={onMenu}
      delayLongPress={350}
    />
  )
}
