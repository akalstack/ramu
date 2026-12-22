import { useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { CircleDot, Clapperboard, Square } from '../icons'
import { RECORDING_ENDED, type ThreadRecording } from '@ramu/shared/recording'
import { useSay } from '../i18n'
import { useLatestStore, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useRecording } from '../runtime/useRecording'
import { font, radius, slopFor, space, useTheme } from '../theme'
import type { RowChip } from './ActivityPill'
import AttachmentMedia from './AttachmentMedia'
import { T } from './ui'
import { CardBody, CardHeader, CardLine, TranscriptCard } from './TranscriptCard'

/** Says the agent is recording and what, with its Stop beside it, until it ends. */
export function useRecordingChip(chat: Chat): RowChip | null {
  const say = useSay()
  const recording = useRecording(chat.computerId, chat.taskId)
  const viewOnly = useStoreValue(
    (store) => store.computers?.find((host) => host.id === chat.computerId)?.access === 'viewer',
  )
  if (!recording) return null
  return {
    key: 'recording',
    place: 'recording',
    icon: CircleDot,
    label: say('Recording {0}', { 0: recording.name }),
    tone: 'attention',
    emphasis: true,
    trailing: viewOnly ? <View style={{ width: space.s }} /> : <RecordingStop chat={chat} recordingId={recording.id} />,
  }
}

function RecordingStop({ chat, recordingId }: { chat: Chat; recordingId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const latest = useLatestStore()
  const [stopping, setStopping] = useState(false)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('Stop recording')}
      accessibilityState={{ disabled: stopping }}
      disabled={stopping}
      onPress={() => {
        setStopping(true)
        void latest()
          .invoke(chat.computerId, 'recordings.stop', chat.taskId, recordingId)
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
    <TranscriptCard label={say('Recording of {0}', { 0: recording.name })}>
      <CardHeader
        icon={<Clapperboard size={16} color={c.text2} />}
        title={say('Recording of {0}', { 0: recording.name })}
        muted
      />
      <CardBody>
        <View style={{ paddingLeft: 16 + space.s, gap: space.s }}>
          {recording.video ? <AttachmentMedia file={recording.video} computerId={chat.computerId} /> : null}
          {recording.error ? (
            <T size={font.caption} tone="bad">
              {say(recording.error)}
            </T>
          ) : null}
        </View>
        {facts.length || ended ? (
          <CardLine>{[...facts, ended && say(ended)].filter(Boolean).join(' · ')}</CardLine>
        ) : null}
      </CardBody>
    </TranscriptCard>
  )
}
