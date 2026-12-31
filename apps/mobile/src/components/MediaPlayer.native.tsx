import { useEvent } from 'expo'
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video'
import { useRef, useState } from 'react'
import { AccessibilityInfo, PanResponder, Pressable, View } from 'react-native'
import { Pause, Play, Volume2 } from '../icons'
import { useSay } from '../i18n'
import { clock, seekTarget } from '../runtime/mediaScrub'
import { font, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'
import type { MediaPlayerProps } from './mediaPlayerProps'

/** Video plays with the system's own controls: they scrub, pause, go full screen and cast. */
function VideoPlayerView({ uri, name }: { uri: string; name: string }) {
  const player = useVideoPlayer(uri, (created) => created.play())
  return (
    <VideoView
      player={player}
      nativeControls
      allowsPictureInPicture
      accessibilityLabel={name}
      // On a phone on its side the room is less than its shape asks for: it keeps to the room, not over what is above.
      style={{
        width: '100%',
        aspectRatio: 16 / 9,
        maxHeight: '100%',
        backgroundColor: '#000',
        borderRadius: radius.m,
      }}
    />
  )
}

/** Audio has no picture to carry the system's controls, so these are drawn here: play, pause and a bar to scrub. */
function AudioPlayerView({ uri, name }: { uri: string; name: string }) {
  const say = useSay()
  const { c } = useTheme()
  const player = useVideoPlayer(uri, (created) => {
    created.timeUpdateEventInterval = 0.25
    created.play()
  })
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing })
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  })
  const { status } = useEvent(player, 'statusChange', { status: player.status })
  const duration = player.duration
  const width = useRef(1)
  // While a finger is down the bar follows it, and playback jumps only when it lifts.
  const [dragging, setDragging] = useState<number | null>(null)
  const shown = dragging ?? currentTime
  const fraction = duration > 0 ? Math.min(1, shown / duration) : 0
  const seek = (to: number) => {
    player.currentTime = to
  }
  const scrub = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) =>
        setDragging(seekTarget(event.nativeEvent.locationX, width.current, player.duration)),
      onPanResponderMove: (event) =>
        setDragging(seekTarget(event.nativeEvent.locationX, width.current, player.duration)),
      onPanResponderRelease: (event) => {
        seek(seekTarget(event.nativeEvent.locationX, width.current, player.duration))
        setDragging(null)
      },
      onPanResponderTerminate: () => setDragging(null),
    }),
  ).current
  return (
    <View style={{ width: '100%', gap: space.l, alignItems: 'center' }}>
      <View
        style={{
          width: 96,
          height: 96,
          borderRadius: radius.l,
          backgroundColor: c.fill,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Volume2 size={40} color={c.text2} />
      </View>
      <T weight="600" numberOfLines={2} style={{ textAlign: 'center' }}>
        {name}
      </T>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={say('Playback position')}
        accessibilityValue={{ text: `${clock(shown)} / ${clock(duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1
          seek(Math.max(0, Math.min(duration || 0, player.currentTime + direction * 10)))
          AccessibilityInfo.announceForAccessibility(clock(player.currentTime))
        }}
        onLayout={(event) => (width.current = Math.max(1, event.nativeEvent.layout.width))}
        {...scrub.panHandlers}
        style={{ width: '100%', height: 44, justifyContent: 'center' }}
      >
        <View style={{ height: 4, borderRadius: 2, backgroundColor: c.fill }}>
          <View style={{ width: `${fraction * 100}%`, height: 4, borderRadius: 2, backgroundColor: c.text }} />
        </View>
        <View
          style={{
            position: 'absolute',
            left: `${fraction * 100}%`,
            marginLeft: -8,
            width: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: c.text,
          }}
        />
      </View>
      <View style={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between' }}>
        <T size={font.caption} tone="text2" mono>
          {clock(shown)}
        </T>
        <T size={font.caption} tone="text2" mono>
          {status === 'loading' ? '…' : clock(duration)}
        </T>
      </View>
      <PlayButton player={player} playing={isPlaying} label={isPlaying ? say('Pause') : say('Play')} />
    </View>
  )
}

function PlayButton({ player, playing, label }: { player: VideoPlayer; playing: boolean; label: string }) {
  const { c } = useTheme()
  const Icon = playing ? Pause : Play
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap()
        if (playing) player.pause()
        else {
          // Pressing play at the end starts over, as every player does.
          if (player.duration > 0 && player.currentTime >= player.duration - 0.25) player.currentTime = 0
          player.play()
        }
      }}
      style={({ pressed }) => ({
        width: 64,
        height: 64,
        borderRadius: radius.full,
        backgroundColor: c.text,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon size={26} color={c.surface} fill={c.surface} />
    </Pressable>
  )
}

export default function MediaPlayer({ uri, kind, name }: MediaPlayerProps) {
  return kind === 'video' ? <VideoPlayerView uri={uri} name={name} /> : <AudioPlayerView uri={uri} name={name} />
}
