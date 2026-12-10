import { Linking, Pressable, View } from 'react-native'
import type { JourneyStep, ThreadJourney } from '@ramu/shared/chat/threadJourney'
import { Check, CircleX, ExternalLink, Minus } from '../icons'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { T, toneColor, type Tone } from './ui'

const DOT = 18

/**
 * The thread's path to done, one step a line: what it finished, the step it stands on in the tone of its state chip
 * with why it waits there, and what is left. A delivered step opens its pull request; a landed commit copies on a long
 * press.
 */
export function ThreadJourneySteps({
  journey,
  tone,
  extra,
}: {
  journey: ThreadJourney
  /** The state chip's tone, so the current step reads in the same colour. */
  tone: Tone
  /** Lines under the current step that only the screen knows: what lets it continue, and the goal. */
  extra?: string[]
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View style={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
      {journey.steps.map((step, index) => {
        const last = index === journey.steps.length - 1
        const current = step.state === 'current'
        const label = say(step.label, step.values)
        const lines = [
          step.note ? say(step.note.label, step.note.values) : null,
          step.detail ? say(step.detail.label, step.detail.values) : null,
          ...(current ? (extra ?? []) : []),
        ].filter((line): line is string => !!line)
        const body = (
          <View style={{ flex: 1, minWidth: 0, paddingBottom: last ? 0 : space.m, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <T
                size={font.control}
                weight={current || step.state === 'failed' ? '600' : '500'}
                tone={
                  step.state === 'todo' || step.state === 'skipped' ? 'text3' : step.state === 'failed' ? 'bad' : 'text'
                }
                numberOfLines={1}
                style={{ flexShrink: 1 }}
                copyable={step.commit ?? false}
              >
                {label}
              </T>
              {step.url ? <ExternalLink size={13} color={c.text2} /> : null}
            </View>
            {lines.map((line, at) => (
              <T
                key={at}
                size={font.caption}
                tone={step.state === 'failed' && at === 0 ? 'bad' : at === 0 && current ? 'text2' : 'text3'}
                numberOfLines={3}
              >
                {line}
              </T>
            ))}
          </View>
        )
        const url = step.url
        return (
          <View
            key={step.id}
            style={{ flexDirection: 'row', gap: space.m }}
            accessible={!url}
            accessibilityLabel={[label, stateWord(step, say), ...lines].filter(Boolean).join(', ')}
          >
            <View style={{ width: DOT, alignItems: 'center' }}>
              <Mark step={step} tone={tone} />
              {last ? null : (
                <View
                  style={{
                    flex: 1,
                    width: 1.5,
                    marginVertical: 2,
                    backgroundColor: step.state === 'done' ? c.text3 : c.line,
                  }}
                />
              )}
            </View>
            {url ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={label}
                accessibilityHint={say('Opens the pull request')}
                onPress={() => void Linking.openURL(url)}
                style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.6 : 1 })}
              >
                {body}
              </Pressable>
            ) : (
              body
            )}
          </View>
        )
      })}
    </View>
  )
}

function stateWord(step: JourneyStep, say: ReturnType<typeof useSay>): string {
  switch (step.state) {
    case 'done':
      return say('Done')
    case 'current':
      return say('Current step')
    case 'failed':
      return say('Failed')
    case 'skipped':
      return say('Skipped')
    case 'todo':
      return say('Not yet')
  }
}

/** A check for a finished step, a filled dot for the one it stands on, a ring for what is left. */
function Mark({ step, tone }: { step: JourneyStep; tone: Tone }) {
  const { c } = useTheme()
  const ring = (color: string, fill?: string) => (
    <View
      style={{
        width: 12,
        height: 12,
        marginVertical: 3,
        borderRadius: 6,
        borderWidth: 1.5,
        borderColor: color,
        backgroundColor: fill ?? 'transparent',
      }}
    />
  )
  switch (step.state) {
    case 'done':
      return <Check size={DOT} color={c.ok} strokeWidth={2.2} />
    case 'failed':
      return <CircleX size={DOT} color={c.bad} />
    case 'skipped':
      return <Minus size={DOT} color={c.text3} />
    case 'current':
      return ring(toneColor(c, tone), toneColor(c, tone))
    case 'todo':
      return ring(c.line)
  }
}
