import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  POINTER_DOT,
  POINTER_EDGE,
  POINTER_MOVE_MS,
  POINTER_PRESS_MS,
  POINTER_RING,
  type AgentPointer,
  type PicturePoint,
} from '@ramu/shared/agentPointer'
import type { AgentDoing } from '@ramu/shared/control/doing'
import { MOTION_EASING_CSS } from '@ramu/shared/tokens'
import { motionOff } from '../lib/spring'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'

interface AgentActs {
  pointer: AgentPointer | null
  doing: AgentDoing | null
}
const NOT_ACTING: AgentActs = { pointer: null, doing: null }

/** Where the agent acts on a screen and what it does, as its host says it; neither when the screen is out of reach. */
export function useAgentActs(screen: string | null): AgentActs {
  const { id: host } = useHost()
  const { offline } = useHostConnection()
  const [acts, setActs] = useState(NOT_ACTING)
  useEffect(() => {
    setActs(NOT_ACTING)
    if (!screen || offline) return
    return onHostEvent(host, 'agent:pointer', (next) => {
      if (next.id === screen) setActs({ pointer: next.pointer, doing: next.doing ?? null })
    })
  }, [screen, host, offline])
  return acts
}

/** The largest box of the picture's shape inside its container, as `object-contain` draws the picture. */
export const pictureBox = ({ width, height }: { width: number; height: number }): CSSProperties => ({
  width: `min(100cqw, ${(width / height) * 100}cqh)`,
  aspectRatio: `${width} / ${height}`,
})

/** The layer is as large as the picture, so a share of its own size puts its corner on the point at any size. */
export const pointTransform = ({ x, y }: PicturePoint) => `translate(${x * 100}%, ${y * 100}%)`

/**
 * The agent's pointer over a picture drawn with `object-contain` in the same box. It takes no clicks, and only its own
 * layer is drawn again when it moves.
 */
export function AgentPointerLayer({
  pointer,
  picture,
  style,
}: {
  pointer: AgentPointer | null
  picture: { width: number; height: number } | null
  /** The picture's own zoom, when the picture carries it itself. */
  style?: CSSProperties
}) {
  const layer = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const last = useRef<PicturePoint | null>(null)
  const id = pointer?.id
  useLayoutEffect(() => {
    if (!pointer) {
      last.current = null
      return
    }
    const still = motionOff()
    const from = pointer.from ?? last.current
    last.current = pointer
    if (from && !still)
      layer.current?.animate([{ transform: pointTransform(from) }, { transform: pointTransform(pointer) }], {
        duration: POINTER_MOVE_MS,
        easing: MOTION_EASING_CSS,
      })
    if (pointer.press)
      ring.current?.animate(
        still
          ? [{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }]
          : [
              { opacity: 1, transform: 'scale(0.6)' },
              { opacity: 0, transform: 'scale(1.4)' },
            ],
        { duration: POINTER_PRESS_MS, easing: 'ease-out' },
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- an action is played once, by its id
  }, [id])
  if (!pointer || !picture?.width || !picture.height) return null
  const centred = (size: number): CSSProperties => ({
    position: 'absolute',
    width: size,
    height: size,
    left: -size / 2,
    top: -size / 2,
    borderRadius: '50%',
  })
  return (
    <div
      aria-hidden
      data-agent-pointer
      className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden"
      style={{ containerType: 'size', ...style }}
    >
      <div className="relative" style={pictureBox(picture)}>
        <div ref={layer} className="absolute inset-0" style={{ transform: pointTransform(pointer) }}>
          <span
            ref={ring}
            style={{ ...centred(POINTER_RING), border: `${POINTER_EDGE}px solid var(--accent)`, opacity: 0 }}
          />
          {!pointer.inPicture && (
            <span
              style={{
                ...centred(POINTER_DOT),
                background: 'var(--accent)',
                border: `${POINTER_EDGE}px solid white`,
                boxSizing: 'border-box',
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

/** The thin accent line around the picture while the agent acts in it. It takes no clicks and covers nothing. */
export function AgentOutline({
  picture,
  style,
}: {
  picture: { width: number; height: number } | null
  style?: CSSProperties
}) {
  if (!picture?.width || !picture.height) return null
  return (
    <div
      aria-hidden
      data-agent-outline
      className="pointer-events-none absolute inset-0 grid place-items-center"
      style={{ containerType: 'size', ...style }}
    >
      <div className="outline-1 -outline-offset-1 outline-brand" style={pictureBox(picture)} />
    </div>
  )
}
