import { useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { CircleDot, Clapperboard, Square } from '../icons'
import { RECORDING_ENDED, type ThreadRecording } from '@ramu/shared/recording'
import { useSay } from '../i18n'
import { useLatestStore, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useRecording } from '../runtime/useRecording'
import { font, radius, slopFor, space, useTheme } from '../theme'
import { ActivityPill } from './ActivityPill'
import AttachmentVideo from './AttachmentVideo'
import { Card, T } from './ui'

/** Says the agent is recording and what, with its Stop beside it, until it ends. */
export function RecordingNotice({ chat }: { chat: Chat }) {
  const say = useSay()
  const { c } = useTheme()
  const recording = useRecording(chat.computerId, chat.taskId)
  const [stopping, setStopping] = useState(false)
  const latest = useLatestStore()
  const viewOnly = useStoreValue(
    (store) => store.computers.find((host) => host.id === chat.computerId)?.access === 'viewer',
  )
  if (!recording) return null
  const label = say('Recording {0}', { 0: recording.name })
  return (
    <ActivityPill
      icon={CircleDot}
      label={label}
      tone="attention"
      emphasis
      trailing={
        viewOnly ? (
          <View style={{ width: space.s }} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={say('Stop recording')}
            accessibilityState={{ disabled: stopping }}
            disabled={stopping}
            onPress={() => {
              setStopping(true)
              void latest()
                .invoke(chat.computerId, 'recordings.stop', chat.taskId, recording.id)
                .catch((error) =>
                  Alert.alert(say('Could not stop recording'), error instanceof Error ? error.message : String(error)),
                )
                .finally(() => setStopping(false))
            }}
            hitSlop={slopFor(26)}
            style={{
              width: 26,
              height: 26,
              marginLeft: space.xs,
              marginRight: 3,
              borderRadius: radius.full,
              overflow: 'hidden',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: stopping ? 0.4 : 1,
            }}
          >
            <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bad, opacity: 0.18 }]} />
            <Square size={10} color={c.bad} fill={c.bad} />
          </Pressable>
        )
      }
    />
  )
}

/** A finished recording: its video, how long and smooth it really was, and why it ended when the agent did not end it. */
export function RecordingCard({ recording, chat }: { recording: ThreadRecording; chat: Chat }) {
  const say = useSay()
  const { c } = useTheme()
  const ended = RECORDING_ENDED[recording.endedBy]
  const facts = recording.frames
    ? [
        say('{0}s', { 0: recording.seconds }),
        say(recording.frames === 1 ? '1 frame' : '{0} frames', { 0: recording.frames }),
        say('up to {0} frames a second', { 0: recording.peakFps }),
      ]
    : []
  return (
    <Card style={{ padding: space.m, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Clapperboard size={14} color={c.text2} />
        <T weight="600" numberOfLines={2} style={{ flex: 1 }}>
          {say('Recording of {0}', { 0: recording.name })}
        </T>
      </View>
      {recording.video ? <AttachmentVideo file={recording.video} computerId={chat.computerId} /> : null}
      {recording.error ? <T tone="bad">{say(recording.error)}</T> : null}
      {facts.length || ended ? (
        <T size={font.caption} tone="text2">
          {[...facts, ended && say(ended)].filter(Boolean).join(' · ')}
        </T>
      ) : null}
    </Card>
  )
}
