export interface MediaPlayerProps {
  /** A `file://` address on this phone, or the host's single-file address for a streamed attachment. */
  uri: string
  kind: 'video' | 'audio'
  name: string
}
