import { createElement } from 'react'
import type { MediaPlayerProps } from './mediaPlayerProps'

/**
 * The browser companion's player: the browser's own audio and video controls, which scrub the same way. The phone
 * app plays with its native players (MediaPlayer.native.tsx).
 */
export default function MediaPlayer({ uri, kind, name }: MediaPlayerProps) {
  return createElement(kind === 'video' ? 'video' : 'audio', {
    src: uri,
    controls: true,
    'aria-label': name,
    style: kind === 'video' ? { width: '100%', maxHeight: '100%', background: '#000' } : { width: '100%' },
  })
}
