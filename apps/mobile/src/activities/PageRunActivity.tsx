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
} from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets'

/** A page run on the Lock Screen and in the Dynamic Island while it works: the page, its latest step and the time. */
export interface PageRunActivityProps {
  page: string
  run: string
  step: string
  startedAt: number
  phase: 'running' | 'done' | 'failed' | 'stopped'
  locale: 'en' | 'id'
}

function PageRunLayout(props: PageRunActivityProps, environment: LiveActivityEnvironment) {
  'widget'
  const id = props.locale === 'id'
  const accent = environment.colorScheme === 'light' ? '#5b47e6' : '#9d90ff'
  const symbol =
    props.phase === 'done' ? 'checkmark.circle.fill' : props.phase === 'running' ? 'sparkles' : 'xmark.circle'
  const status =
    props.phase === 'done'
      ? id
        ? 'Selesai'
        : 'Done'
      : props.phase === 'running'
        ? props.step
        : id
          ? 'Berhenti'
          : 'Stopped'
  const secondary = foregroundStyle({ type: 'hierarchical', style: 'secondary' })
  return {
    banner: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 16 })]}>
        <HStack spacing={10}>
          <Image systemName={symbol} color={accent} modifiers={[font({ size: 20 })]} />
          <VStack alignment="leading" spacing={2}>
            <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{props.run}</Text>
            <Text modifiers={[font({ size: 12 }), secondary]}>{props.page}</Text>
          </VStack>
          <Spacer />
          {props.phase === 'running' ? (
            <Text
              date={new Date(props.startedAt)}
              dateStyle="timer"
              modifiers={[font({ size: 15, design: 'monospaced' })]}
            />
          ) : null}
        </HStack>
        <Text modifiers={[font({ size: 13 }), secondary]}>{status}</Text>
      </VStack>
    ),
    // A little room on the outer sides, off the island's rounded ends.
    compactLeading: (
      <HStack modifiers={[padding({ leading: 4 })]}>
        <Image systemName={symbol} color={accent} modifiers={[font({ size: 14 })]} />
      </HStack>
    ),
    compactTrailing: (
      <HStack modifiers={[padding({ trailing: 4 })]}>
        {props.phase === 'running' ? (
          // A running timer takes all the width it is offered: as wide as "9:59", then "59:59" from the first update
          // near ten minutes, and smaller when it outgrows that.
          <Text
            date={new Date(props.startedAt)}
            dateStyle="timer"
            modifiers={[
              font({ size: 12 }),
              monospacedDigit(),
              multilineTextAlignment('trailing'),
              lineLimit(1),
              minimumScaleFactor(0.65),
              frame({ width: Date.now() - props.startedAt < 9 * 60_000 ? 29 : 37, alignment: 'trailing' }),
            ]}
          />
        ) : (
          <Image systemName={symbol} color={accent} modifiers={[font({ size: 14 })]} />
        )}
      </HStack>
    ),
    minimal: <Image systemName={symbol} color={accent} modifiers={[font({ size: 14 })]} />,
    expandedLeading: <Image systemName={symbol} color={accent} modifiers={[font({ size: 14 })]} />,
    expandedTrailing: <Text modifiers={[font({ size: 13 }), secondary]}>{props.page}</Text>,
    expandedBottom: (
      <VStack alignment="leading" spacing={4}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{props.run}</Text>
        <Text modifiers={[font({ size: 13 }), secondary]}>{status}</Text>
      </VStack>
    ),
  }
}

export const PageRunActivityFactory = createLiveActivity<PageRunActivityProps>('RamuPageRun', PageRunLayout)
