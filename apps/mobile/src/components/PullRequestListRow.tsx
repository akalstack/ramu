import { View } from 'react-native'
import { forgeBrand } from '@ramu/shared/brands'
import {
  FORGE_NAMES,
  pullRequestRef,
  pullRequestRowTime,
  type MergedPullRequestRow,
  pullRequestWaitingDetail,
} from '@ramu/shared/pullRequests'
import { MessageSquare, MessagesSquare } from '../icons'
import { ROW_FONT_LIMIT, font, useTheme } from '../theme'
import { ago, useSay } from '../i18n'
import { T } from './ui'
import { ListRow } from './ListRow'
import { BrandIcon } from './Logos'
import { PullRequestGlyph } from './PullRequestParts'
import { StatusGlyph } from './StatusGlyph'
import { checksAside, diffCount, pullRequestRepoLabel, pullRequestRowStage } from '../runtime/pullRequestList'

/** Where the row's text starts after its 36pt glyph tile, so dividers start at the text as the other lists do. */
export const PULL_REQUEST_ROW_TEXT_INSET = 16 + 36 + 12

/**
 * One pull request in the list, matching the desktop row grammar: its state shape in its state colour at the lead,
 * the title on the first line ending with the coloured stage word (and failing/running checks when separate) right
 * before its age, and on the second line the forge mark, repository and number, optional author, open review threads,
 * linked thread indicator and host, with diff size right-aligned at the end. A tap opens it; a long press opens its
 * detail sheet with the rest.
 */
export function PullRequestListRow({
  row,
  hostName,
  elsewhere,
  selected,
  showAuthor = true,
  showDiffSize = true,
  stack,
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
  /** Whether the author login shows beside the repository on the second line. */
  showAuthor?: boolean
  /** Whether the diff line counts show at the end of the second line. */
  showDiffSize?: boolean
  /** Its place in its stack of pull requests, from the bottom. */
  stack?: { position: number; total: number }
  onOpen: () => void
  onMenu: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const { pr } = row
  const thread = row.threads.at(-1)
  const stage = pullRequestRowStage(row)
  const waiting = pullRequestWaitingDetail(row.stage, pr.waiting, say)
  const where = [
    `${row.repoName} ${pullRequestRef(row.service, pr.number)}`,
    stack ? say('Stack {0}/{1}', { 0: stack.position, 1: stack.total }) : null,
    showAuthor && pr.author ? pr.author : null,
    hostName ? `${hostName}${elsewhere ? ` +${elsewhere}` : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const sized = pr.additions !== undefined && pr.deletions !== undefined
  const checks = checksAside(row) ? (pr.checks === 'failure' ? 'failure' : 'pending') : null
  return (
    <ListRow
      lead={<PullRequestGlyph pr={pr} size={18} />}
      title={pr.title}
      titleTone={pr.draft ? 'text2' : undefined}
      meta={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {stage.running ? <StatusGlyph status="running" size={12} label={null} /> : null}
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.caption}
            weight="500"
            tone={stage.tone}
            numberOfLines={1}
          >
            {say(stage.label, stage.values)}
          </T>
          {checks ? <StatusGlyph status={checks === 'failure' ? 'failed' : 'running'} size={12} label={null} /> : null}
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.control}
            tone="text3"
            numberOfLines={1}
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {ago(pullRequestRowTime(pr))}
          </T>
        </View>
      }
      detailRow={
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <BrandIcon brand={forgeBrand(row.service)} size={12} />
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.rowSecondary}
            tone="text2"
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {where}
          </T>
          {pr.openThreads ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 }}>
              <MessageSquare size={11} color={c.text3} />
              <T
                maxFontSizeMultiplier={ROW_FONT_LIMIT}
                size={font.caption}
                tone="text3"
                numberOfLines={1}
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {String(pr.openThreads)}
              </T>
            </View>
          ) : null}
          {thread ? <MessagesSquare size={11} color={c.text3} /> : null}
        </View>
      }
      end={
        showDiffSize && sized ? (
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.caption}
            mono
            numberOfLines={1}
            style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}
          >
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.caption}
              mono
              tone="ok"
            >{`+${diffCount(pr.additions!)}`}</T>{' '}
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.caption}
              mono
              tone="bad"
            >{`−${diffCount(pr.deletions!)}`}</T>
          </T>
        ) : undefined
      }
      selected={selected}
      accessibilityLabel={[
        say('Pull request #{0}: {1}', { 0: pr.number, 1: pr.title }),
        pullRequestRepoLabel(row),
        FORGE_NAMES[row.service],
        pr.author ?? null,
        waiting ?? say(stage.label, stage.values),
        checks ? say(checks === 'failure' ? 'Checks failing' : 'Checks running') : null,
        pr.openThreads ? `${pr.openThreads} ${say('Open review threads')}` : null,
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
