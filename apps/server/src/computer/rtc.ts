import { randomUUID, randomBytes } from 'node:crypto'
import { MediaStreamTrack, RTCPeerConnection, RTCRtpCodecParameters } from 'werift'
import {
  packetizeH264,
  VideoFeed,
  type LiveFeed,
  type PacketizerState,
  type VideoInfo,
  type VideoSource,
} from './video'

const MAX_PEERS_PER_THREAD = 4
const CHECK_MS = 2000
const H264 = () =>
  new RTCRtpCodecParameters({
    mimeType: 'video/H264',
    clockRate: 90000,
    rtcpFeedback: [{ type: 'nack' }, { type: 'nack', parameter: 'pli' }, { type: 'goog-remb' }],
    parameters: 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',
  })

interface Peer {
  id: string
  threadId: string
  deviceId: string
  pc: RTCPeerConnection
  feed: LiveFeed
  unsubscribe(): void
}

/**
 * Video viewers over WebRTC. The viewer offers a receive-only video line over the authenticated host connection and this
 * answers with the shared hardware H.264 stream. Candidates are gathered before answering, so nothing else is exchanged.
 * A peer ends when its connection fails or closes, or when its thread no longer allows viewing.
 */
export class RtcViewers {
  private peers = new Map<string, Peer>()
  private timer: ReturnType<typeof setInterval> | null = null
  /** App windows, one feed each, shared by everyone watching that window at that size. */
  private windows = new Map<string, VideoFeed>()
  constructor(
    private readonly feed: VideoFeed,
    /** True while the thread's grant still lets this device watch (and its picture can still be captured). */
    private readonly allowed: (threadId: string, deviceId: string) => boolean | Promise<boolean>,
    private readonly iceServers: { urls: string | string[] }[] = [],
    private readonly windowFeed: (source: VideoSource & { kind: 'window' }) => VideoFeed = (source) =>
      new VideoFeed(source),
  ) {}

  private feedFor(source: VideoSource | LiveFeed): LiveFeed {
    // A test device brings its own stream.
    if ('subscribe' in source) return source
    if (source.kind === 'display') return this.feed
    const key = `${source.app}\n${source.width}x${source.height}`
    let feed = this.windows.get(key)
    if (!feed) {
      feed = this.windowFeed(source)
      this.windows.set(key, feed)
    }
    return feed
  }

  /** How long an answered viewer has to connect before its peer is closed; shorter only in tests. */
  connectWithinMs = 30_000
  /**
   * How long an answer waits for candidates when gathering does not finish, as when the STUN server cannot be reached;
   * shorter only in tests, which connect nowhere.
   */
  gatherWithinMs = 4000

  count(threadId: string): number {
    return [...this.peers.values()].filter((peer) => peer.threadId === threadId).length
  }

  async answer(
    threadId: string,
    deviceId: string,
    offer: string,
    source: VideoSource | LiveFeed = { kind: 'display' },
  ): Promise<{ id: string; sdp: string } & VideoInfo> {
    if (this.count(threadId) >= MAX_PEERS_PER_THREAD) throw new Error('Too many viewers are watching this computer.')
    const feed = this.feedFor(source)
    const pc = new RTCPeerConnection({ codecs: { audio: [], video: [H264()] }, iceServers: this.iceServers })
    const id = randomUUID()
    const track = new MediaStreamTrack({ kind: 'video' })
    const state: PacketizerState = {
      sequence: randomBytes(2).readUInt16BE(0),
      ssrc: randomBytes(4).readUInt32BE(0),
      payloadType: 96,
    }
    let subscription: { info: VideoInfo; unsubscribe(): void } | null = null
    const close = () => this.close(id)
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offer })
      const transceiver = pc.getTransceivers().find((entry) => entry.kind === 'video')
      if (!transceiver) throw new Error('The viewer did not ask for video.')
      transceiver.direction = 'sendonly'
      transceiver.sender.registerTrack(track)
      const codec = transceiver.codecs[0]
      if (codec) state.payloadType = codec.payloadType
      let connected = false
      let started = false
      pc.connectionStateChange.subscribe((connection) => {
        if (connection === 'connected') {
          connected = true
          started = false
          // A key frame sent before the connection was up is gone, and a still screen makes no new one: ask again now
          // and a couple more times in case the first request races the receiver's decoder starting.
          for (const delay of [0, 400, 1200]) setTimeout(() => feed.requestKeyFrame(), delay).unref?.()
        }
        if (connection === 'failed' || connection === 'closed' || connection === 'disconnected') close()
      })
      const start = Date.now()
      subscription = await feed.subscribe((unit) => {
        // A viewer can only start decoding at a key frame; send nothing until the first one.
        if (!connected || (!started && !unit.key)) return
        started = true
        const timestamp = Math.floor(((Date.now() - start) * 90) % 0xffffffff)
        for (const packet of packetizeH264(unit.nalus, timestamp, state)) track.writeRtp(packet)
      })
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      await Promise.race([
        new Promise<void>((resolve) => {
          if (pc.iceGatheringState === 'complete') resolve()
          else pc.iceGatheringStateChange.subscribe((value) => value === 'complete' && resolve())
        }),
        new Promise<void>((resolve) => setTimeout(resolve, this.gatherWithinMs)),
      ])
      const description = pc.localDescription
      if (!description) throw new Error('The video connection could not be prepared.')
      this.peers.set(id, { id, threadId, deviceId, pc, feed, unsubscribe: subscription.unsubscribe })
      // A viewer that went away before connecting (its app closed, its network dropped) never says so, and the peer
      // would keep the screen's encoder running for nobody.
      setTimeout(() => connected || this.close(id), this.connectWithinMs).unref?.()
      this.watch()
      return { id, sdp: description.sdp, ...subscription.info }
    } catch (error) {
      subscription?.unsubscribe()
      await pc.close().catch(() => {})
      throw error
    }
  }

  /** The viewer asks for a fresh key frame, for example after packet loss. Only its own peer can ask. */
  keyFrame(id: string, deviceId: string) {
    const peer = this.peers.get(id)
    if (peer?.deviceId === deviceId) peer.feed.requestKeyFrame()
  }

  /** Only the device that opened a peer can close it. */
  closeFor(id: string, deviceId: string) {
    if (this.peers.get(id)?.deviceId === deviceId) this.close(id)
  }

  close(id: string) {
    const peer = this.peers.get(id)
    if (!peer) return
    this.peers.delete(id)
    peer.unsubscribe()
    void peer.pc.close().catch(() => {})
    if (!this.peers.size && this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  closeThread(threadId: string) {
    for (const peer of [...this.peers.values()]) if (peer.threadId === threadId) this.close(peer.id)
  }

  closeAll() {
    for (const id of [...this.peers.keys()]) this.close(id)
    this.feed.stop()
    for (const feed of this.windows.values()) feed.stop()
    this.windows.clear()
  }

  private watch() {
    if (this.timer) return
    this.timer = setInterval(() => {
      for (const peer of [...this.peers.values()])
        void Promise.resolve(this.allowed(peer.threadId, peer.deviceId)).then(
          (ok) => ok || this.close(peer.id),
          () => this.close(peer.id),
        )
    }, CHECK_MS)
    this.timer.unref?.()
  }
}
