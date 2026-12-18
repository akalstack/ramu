import { Pressable, View } from 'react-native'
import { forgeBrand } from '@ramu/shared/brands'
import { FONT_WEIGHTS, ROW_LINE_GAP } from '@ramu/shared/tokens'
import {
  FORGE_NAMES,
  pullRequestRowTime,
  type MergedPullRequestRow,
  pullRequestWaitingDetail,
} from '@ramu/shared/pullRequests'
import { pullRequestRowModel, type PullRequestReviewerState } from '@ramu/shared/pullRequestRowModel'
import { pullRequestStateOf } from '@ramu/shared/pullRequestState'
import { Check, MessageSquare, MessagesSquare, TriangleAlert, X } from '../icons'
import { ROW_FONT_LIMIT, font, radius, space, useRowHeight, useTheme } from '../theme'
import { ago, useSay } from '../i18n'
import { T, paletteTone } from './ui'
import { CommentAvatar } from './CommentAvatar'
import { BrandIcon } from './Logos'
import { PullRequestGlyph, StateBadge } from './PullRequestParts'
import { diffCount, pullRequestRepoLabel } from '../runtime/pullRequestList'

const FACT_FACE = 22
const LEAD = 22

/** A reviewer's face with a corner mark for what they said, so approval and requested changes read without words. */
function ReviewerFace({
  computerId,
  login,
  state,
}: {
  computerId: string
  login: string
  state: PullRequestReviewerState
}) {
  const { c } = useTheme()
  const Mark = state === 'approved' ? Check : state === 'changes-requested' ? X : null
  const tone = c[paletteTone(state === 'approved' ? 'ok' : 'warn')]
  return (
    <View style={{ width: FACT_FACE, height: FACT_FACE }}>
      <CommentAvatar computerId={computerId} name={login} size={FACT_FACE} />
      {Mark ? (
        <View
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: 12,
            height: 12,
            borderRadius: radius.full,
            borderWidth: 1.5,
            borderColor: c.page,
            backgroundColor: tone,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Mark size={8} color={c.page} strokeWidth={3.5} />
        </View>
      ) : null}
    </View>
  )
}

/**
 * One pull request in the list, in three lines from the shared row model: the title (up to two lines) with its age;
 * the repository, number, author and stack place; then the facts: status pills, reviewers with what they said, open
 * threads and the diff size. Colour sits on the lead mark and the pills only. The facts line is always drawn at its
 * full height, so a pill arriving later moves nothing. A tap opens it; a long press opens its detail sheet.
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
  /** Whether the author shows beside the repository on the second line. */
  showAuthor?: boolean
  /** Whether the diff line counts show on the facts line. */
  showDiffSize?: boolean
  /** Its place in its stack of pull requests, from the bottom. */
  stack?: { position: number; total: number }
  onOpen: () => void
  onMenu: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const minHeight = useRowHeight(60)
  const factsHeight = useRowHeight(FACT_FACE)
  const { pr } = row
  const model = pullRequestRowModel(row, { stack, showAuthor, showDiffSize })
  const thread = row.threads.at(-1)
  const state = pullRequestStateOf(pr, {}, row.stage)
  const waiting = pullRequestWaitingDetail(row.stage, pr.waiting, say)
  const place = [
    model.stack ? say('Stack {0}/{1}', { 0: model.stack.position, 1: model.stack.total }) : null,
    hostName ? `${hostName}${elsewhere ? ` +${elsewhere}` : ''}` : null,
  ].filter(Boolean)
  const reviewerWords = {
    approved: say('Approved'),
    'changes-requested': say('Changes requested'),
    requested: say('Review requested'),
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        say('Pull request #{0}: {1}', { 0: pr.number, 1: pr.title }),
        pullRequestRepoLabel(row),
        FORGE_NAMES[row.service],
        pr.author ?? null,
        ...state.badges.map((badge) => say(badge.label, badge.values)),
        waiting,
        ...model.reviewers.map((who) => `${who.login}: ${reviewerWords[who.state]}`),
        model.openThreads ? `${model.openThreads} ${say('Open review threads')}` : null,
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
      style={({ pressed }) => ({
        minHeight,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.m,
        paddingHorizontal: space.l,
        paddingVertical: space.m,
        backgroundColor: pressed ? c.pressed : selected ? c.accentSoft : 'transparent',
      })}
    >
      <View style={{ width: LEAD, height: LEAD, marginTop: 1, alignItems: 'center', justifyContent: 'center' }}>
        {model.mark === 'conflict' ? (
          <TriangleAlert size={LEAD - 2} color={c.bad} strokeWidth={2} />
        ) : (
          <PullRequestGlyph pr={pr} size={LEAD - 2} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.rowTitle}
            weight={FONT_WEIGHTS.medium}
            tone={model.draft ? 'text2' : undefined}
            numberOfLines={2}
            style={{ flex: 1, minWidth: 0 }}
          >
            {model.title}
          </T>
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.control}
            tone="text3"
            numberOfLines={1}
            style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}
          >
            {ago(pullRequestRowTime(pr))}
          </T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <BrandIcon brand={forgeBrand(row.service)} size={12} />
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.rowSecondary}
            tone="text2"
            numberOfLines={1}
            style={{ flexShrink: 1, minWidth: 0 }}
          >
            {`${model.repo} ${model.ref}`}
          </T>
          {model.author || place.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 2, minWidth: 0 }}>
              {model.author ? (
                <CommentAvatar computerId={row.host} name={model.author.login} url={model.author.avatarUrl} size={16} />
              ) : null}
              <T
                maxFontSizeMultiplier={ROW_FONT_LIMIT}
                size={font.rowSecondary}
                tone="text3"
                numberOfLines={1}
                style={{ flexShrink: 1, minWidth: 0 }}
              >
                {[model.author?.login, ...place].filter(Boolean).join(' · ')}
              </T>
            </View>
          ) : null}
        </View>
        {/* Always drawn at its full height, so a pill or a face arriving later moves nothing. */}
        <View
          style={{
            minHeight: factsHeight,
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: space.s,
            rowGap: 4,
            marginTop: 2,
          }}
        >
          {model.pills.map((badge) => (
            <StateBadge key={badge.key} state={badge} />
          ))}
          {model.morePills.length ? (
            <T
              size={font.caption}
              weight="600"
              tone="text2"
              accessibilityLabel={say('Also: {0}', {
                0: model.morePills.map((b) => say(b.label, b.values)).join(', '),
              })}
            >
              {say('+{0}', { 0: model.morePills.length })}
            </T>
          ) : null}
          {model.reviewers.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {model.reviewers.map((who) => (
                <ReviewerFace key={who.login} computerId={row.host} login={who.login} state={who.state} />
              ))}
              {model.moreReviewers ? (
                <T size={font.caption} weight="600" tone="text2">
                  {say('+{0}', { 0: model.moreReviewers })}
                </T>
              ) : null}
            </View>
          ) : null}
          {model.openThreads ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <MessageSquare size={13} color={c.text3} />
              <T
                maxFontSizeMultiplier={ROW_FONT_LIMIT}
                size={font.caption}
                tone="text3"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {String(model.openThreads)}
              </T>
            </View>
          ) : null}
          {model.linked ? <MessagesSquare size={13} color={c.text3} /> : null}
          {model.diff ? (
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.caption}
              mono
              numberOfLines={1}
              style={{ marginLeft: 'auto', fontVariant: ['tabular-nums'] }}
            >
              <T maxFontSizeMultiplier={ROW_FONT_LIMIT} size={font.caption} mono tone="ok">
                {`+${diffCount(model.diff.additions)}`}
              </T>{' '}
              <T maxFontSizeMultiplier={ROW_FONT_LIMIT} size={font.caption} mono tone="bad">
                {`−${diffCount(model.diff.deletions)}`}
              </T>
            </T>
          ) : null}
        </View>
      </View>
    </Pressable>
  )
}

/** A row's place while the list loads: the same three lines at the same height, so rows arriving move nothing. Still, so Reduce Motion needs no case. */
export function PullRequestRowSkeleton() {
  const { c } = useTheme()
  const minHeight = useRowHeight(60)
  const factsHeight = useRowHeight(FACT_FACE)
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.s, backgroundColor: c.fill }} />
  )
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        minHeight,
        flexDirection: 'row',
        gap: space.m,
        paddingHorizontal: space.l,
        paddingVertical: space.m,
      }}
    >
      <View style={{ width: LEAD, height: LEAD, borderRadius: radius.full, backgroundColor: c.fill }} />
      <View style={{ flex: 1, gap: ROW_LINE_GAP }}>
        {bar('82%', 17)}
        {bar('48%', 13)}
        <View style={{ minHeight: factsHeight, justifyContent: 'center', marginTop: 2 }}>{bar('36%', 16)}</View>
      </View>
    </View>
  )
}
