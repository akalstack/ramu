import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import {
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  resizable,
} from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets'
import type { MobileLiveActivityContent } from '@ramu/shared/api'

/**
 * Pure SwiftUI layouts serialized into the native ActivityKit extension. The function runs there on its own, so it
 * imports nothing and words come in both of the app's languages. A host's pushes carry counts only, so the thread
 * rows and their counts are read as optional.
 */
function WorkActivity(props: MobileLiveActivityContent, environment: LiveActivityEnvironment) {
  'widget'
  const id = props.locale === 'id'
  const failedCount = props.failed || 0
  const doneCount = props.done || 0
  const heldCount = props.held || 0
  const workingCount = Math.max(0, props.running - heldCount)
  const tone = props.tone
  const rows = props.rows || []
  // Out of date only once iOS says so.
  const stale = !!environment.isStale
  const light = environment.colorScheme === 'light'
  const pick = (dark: string, onLight: string, island: boolean) =>
    environment.isLuminanceReduced ? '#ffffff' : island || !light ? dark : onLight
  // The Dynamic Island is always black, so it takes the dark colors; the Lock Screen follows the system.
  const toneColor = (which: string, island: boolean) =>
    stale
      ? pick('#a5a5ae', '#6e6e78', island)
      : which === 'attention'
        ? pick('#f2b149', '#a15f00', island)
        : which === 'failed'
          ? pick('#ff6f66', '#c8312b', island)
          : which === 'done'
            ? pick('#4cc77a', '#1a7f45', island)
            : which === 'waiting'
              ? pick('#a5a5ae', '#6e6e78', island)
              : pick('#9d90ff', '#5b47e6', island)
  const accent = toneColor(tone, false)
  const islandAccent = toneColor(tone, true)
  // Ramu's own mark, a template image in the activity's asset catalog, in the system's primary color: white on the
  // dark Live Activity and the Dynamic Island, and the system's single color in StandBy and the always-on display.
  // The state's color stays on the status beside it. An image takes its color from the stack it fills.
  const mark = (height: number) => (
    <HStack
      modifiers={[
        frame({ width: Math.round(height * 0.92), height }),
        foregroundStyle({ type: 'hierarchical', style: 'primary' }),
      ]}
    >
      <Image assetName="RamuMark" modifiers={[resizable()]} />
    </HStack>
  )
  const symbol =
    tone === 'attention'
      ? 'hand.raised.fill'
      : tone === 'failed'
        ? 'xmark.circle.fill'
        : tone === 'done'
          ? 'checkmark.circle.fill'
          : tone === 'waiting'
            ? 'clock'
            : 'ellipsis'
  const statusWord = (status: string) =>
    status === 'approval'
      ? id
        ? 'Perlu persetujuan'
        : 'Needs approval'
      : status === 'question'
        ? id
          ? 'Pertanyaan'
          : 'Question'
        : status === 'limit'
          ? id
            ? 'Batas tercapai'
            : 'Limit reached'
          : status === 'input'
            ? id
              ? 'Perlu kamu'
              : 'Needs you'
            : status === 'failed'
              ? id
                ? 'Gagal'
                : 'Failed'
              : status === 'done'
                ? id
                  ? 'Selesai'
                  : 'Done'
                : status === 'waiting'
                  ? id
                    ? 'Menunggu'
                    : 'Waiting'
                  : id
                    ? 'Bekerja'
                    : 'Working'
  const statusTone = (status: string) =>
    status === 'failed' || status === 'done' || status === 'working'
      ? status
      : status === 'limit' || status === 'waiting'
        ? 'waiting'
        : 'attention'
  // Only counts that are not zero; with none left the work is simply over.
  const parts: string[] = []
  if (props.waiting > 0) parts.push(props.waiting + (id ? ' perlu kamu' : ' needs you'))
  if (workingCount > 0) parts.push(workingCount + (id ? ' berjalan' : ' running'))
  if (heldCount > 0) parts.push(heldCount + (id ? ' menunggu' : ' waiting'))
  if (failedCount > 0) parts.push(failedCount + (id ? ' gagal' : ' failed'))
  if (props.running + props.waiting === 0 && doneCount > 0) parts.push(doneCount + (id ? ' selesai' : ' done'))
  const headline = parts.length ? parts.join(' · ') : id ? 'Semua pekerjaan selesai' : 'All work done'
  const hint = stale
    ? id
      ? 'Buka Ramu untuk memperbarui'
      : 'Open Ramu to update'
    : tone === 'attention'
      ? id
        ? 'Ketuk untuk menjawab'
        : 'Tap to respond'
      : tone === 'failed'
        ? id
          ? 'Ketuk untuk melihat apa yang gagal'
          : 'Tap to see what failed'
        : tone === 'done'
          ? id
            ? 'Ketuk untuk meninjau'
            : 'Tap to review'
          : tone === 'waiting'
            ? id
              ? 'Lanjut dengan sendirinya'
              : 'Goes on by itself'
            : id
              ? 'Agen sedang bekerja'
              : 'Agents working'
  const secondary = foregroundStyle({ type: 'hierarchical', style: 'secondary' })
  const row = (entry: { title: string; status: string } | undefined, island: boolean) =>
    entry ? (
      <HStack spacing={8}>
        <Text modifiers={[font({ size: 13 }), lineLimit(1)]}>{entry.title}</Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 12, weight: 'medium' }),
            foregroundStyle(toneColor(statusTone(entry.status), island)),
          ]}
        >
          {statusWord(entry.status)}
        </Text>
      </HStack>
    ) : null
  // A running timer's text takes all the width it is offered and centres in it, so it sat in the middle of the row.
  // A fixed width as wide as "1:23:45", right-aligned, keeps it at the trailing edge without the row moving as it counts.
  // While all the work waits its time stands still, so nothing counts it on.
  const stillText = props.still
  const timer = (size: number) =>
    stillText ? (
      <Text modifiers={[font({ size, design: 'monospaced' }), lineLimit(1)]}>{stillText}</Text>
    ) : (
      <Text
        date={new Date(props.startedAt)}
        dateStyle="timer"
        modifiers={[
          font({ size, design: 'monospaced' }),
          multilineTextAlignment('trailing'),
          frame({ width: Math.round(size * 4.6), alignment: 'trailing' }),
        ]}
      />
    )
  // As Duet's decision card: the one thread that matters most leads, with what it needs, and the rest is a quiet line
  // of counts under it. Without rows (an older host) the counts lead instead.
  const focus = rows[0]
  const focusTone = focus ? statusTone(focus.status) : tone
  const focusColor = (island: boolean) => toneColor(focusTone, island)
  const ofWaiting =
    focus && focusTone === 'attention' && props.waiting > 1
      ? (id ? ' · 1 dari ' : ' · 1 of ') + Math.min(99, props.waiting)
      : ''
  const label = focus ? statusWord(focus.status) + ofWaiting : 'Ramu'
  const title = focus ? focus.title : headline
  const rest = (island: boolean) =>
    rows.length > 1 ? (
      <VStack alignment="leading" spacing={4}>
        {row(rows[1], island)}
        {row(rows[2], island)}
      </VStack>
    ) : null
  return {
    banner: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 16 })]}>
        <HStack spacing={8}>
          {mark(16)}
          <Text
            modifiers={[
              font({ size: 13, weight: 'semibold' }),
              foregroundStyle(stale ? accent : focusColor(false)),
              lineLimit(1),
            ]}
          >
            {stale ? hint : label}
          </Text>
          <Spacer />
          {!stale && tone === 'working' ? (
            timer(14)
          ) : (
            <Image systemName={symbol} color={accent} modifiers={[font({ size: 16 })]} />
          )}
        </HStack>
        <Text modifiers={[font({ size: 17, weight: 'semibold' }), lineLimit(2)]}>{title}</Text>
        {focus ? <Text modifiers={[font({ size: 13 }), secondary, lineLimit(1)]}>{headline}</Text> : null}
        {rest(false)}
        {!focus && !stale && tone !== 'working' ? (
          <Text modifiers={[font({ size: 13 }), secondary]}>{hint}</Text>
        ) : null}
      </VStack>
    ),
    bannerSmall: (
      <HStack spacing={8} modifiers={[padding({ all: 12 })]}>
        {mark(13)}
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1)]}>{headline}</Text>
      </HStack>
    ),
    // A little room on the outer sides, off the island's rounded ends.
    compactLeading: <HStack modifiers={[padding({ leading: 4 })]}>{mark(15)}</HStack>,
    compactTrailing: (
      <HStack modifiers={[padding({ trailing: 4 })]}>
        {tone === 'attention' && !stale ? (
          <HStack spacing={2}>
            <Image systemName={symbol} color={islandAccent} modifiers={[font({ size: 12 })]} />
            <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(islandAccent)]}>
              {Math.min(99, props.waiting)}
            </Text>
          </HStack>
        ) : tone === 'working' && !stale && workingCount > 0 && !stillText ? (
          // How long the work has gone on, counted by iOS itself; how many threads run is in the expanded view. A
          // running timer takes all the width it is offered, so it gets only what its digits need: "9:59", then
          // "59:59" from the first update near ten minutes. A time that outgrows its width shrinks instead of wrapping.
          <Text
            date={new Date(props.startedAt)}
            dateStyle="timer"
            modifiers={[
              font({ size: 12, weight: 'semibold' }),
              monospacedDigit(),
              foregroundStyle(islandAccent),
              multilineTextAlignment('trailing'),
              lineLimit(1),
              minimumScaleFactor(0.65),
              frame({ width: Date.now() - props.startedAt < 9 * 60_000 ? 29 : 37, alignment: 'trailing' }),
            ]}
          />
        ) : (
          <Image systemName={symbol} color={islandAccent} modifiers={[font({ size: 14 })]} />
        )}
      </HStack>
    ),
    minimal:
      tone === 'working' && !stale && workingCount > 0 ? (
        <Text modifiers={[font({ size: 14, weight: 'semibold', design: 'monospaced' }), foregroundStyle(islandAccent)]}>
          {Math.min(99, workingCount)}
        </Text>
      ) : (
        <Image systemName={symbol} color={islandAccent} modifiers={[font({ size: 14 })]} />
      ),
    expandedLeading: (
      <HStack spacing={6}>
        {mark(14)}
        <Text
          modifiers={[
            font({ size: 13, weight: 'semibold' }),
            foregroundStyle(stale ? islandAccent : focusColor(true)),
            lineLimit(1),
          ]}
        >
          {focus ? label : 'Ramu'}
        </Text>
      </HStack>
    ),
    expandedTrailing: stale ? (
      <Text modifiers={[font({ size: 12 }), foregroundStyle(islandAccent)]}>
        {id ? 'Tidak terkini' : 'Out of date'}
      </Text>
    ) : tone === 'working' ? (
      timer(14)
    ) : (
      <Image systemName={symbol} color={islandAccent} modifiers={[font({ size: 15 })]} />
    ),
    expandedBottom: (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ top: 6, bottom: 4 })]}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), lineLimit(1)]}>{title}</Text>
        {focus ? (
          <Text modifiers={[font({ size: 12 }), secondary, lineLimit(1)]}>{headline}</Text>
        ) : (
          <Text modifiers={[font({ size: 12 }), secondary]}>{hint}</Text>
        )}
        {rest(true)}
      </VStack>
    ),
  }
}

export const WorkActivityFactory = createLiveActivity<MobileLiveActivityContent>('RamuWork', WorkActivity)
