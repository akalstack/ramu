import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { SandboxFrame } from './SandboxFrame'
export interface InteractiveFrameProps {
  html: string
  title: string
  snapshot?: string
  instance: string
  height: number
  theme: Record<string, string>
  onMessage(value: unknown): void
  onStop(): void
  /** The document has drawn its first frame; messages that set what it shows are sent again from here. */
  onPainted?(): void
  /** Messages for the document, delivered once each in id order: page replies, run steps, pick mode. */
  messages?: readonly { id: number; data: object }[]
  /** Larger messages a page may send, such as a photo it picked; documents in a thread stay small. */
  maxMessage?: number
  /** The artifact's id: it opens on an origin of its own and keeps its browser storage between openings. */
  origin?: string
}

/**
 * The browser's frame for an artifact: no origin of its own, so it reaches nothing of this page or of another artifact.
 * What a page keeps in `ramuContent` is kept as on a phone; its own `localStorage` is not there.
 */
export default function InteractiveFrame({
  html,
  title,
  snapshot,
  instance,
  height,
  theme,
  onMessage,
  onPainted,
  messages,
  maxMessage = 40_000,
}: InteractiveFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const callbacks = useRef({ onMessage, onPainted })
  useLayoutEffect(() => {
    callbacks.current = { onMessage, onPainted }
  })
  const [painted, setPainted] = useState<string | null>(null)
  const ready = painted === instance
  const post = useCallback(
    (data: object) => frame.current?.contentWindow?.postMessage({ ramuInteractive: 1, instance, ...data }, '*'),
    [instance],
  )
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const message = event.data as { ramuInteractive?: unknown; instance?: unknown; type?: unknown } | null
      if (message?.ramuInteractive !== 1 || message.instance !== instance) return
      try {
        if (JSON.stringify(message).length > maxMessage) return
      } catch {
        return
      }
      if (message.type === 'ready') setPainted(instance)
      callbacks.current.onMessage(message)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [instance, maxMessage])
  const delivered = useRef(0)
  useEffect(() => {
    if (ready) callbacks.current.onPainted?.()
  }, [ready])
  useEffect(() => {
    if (ready) post({ type: 'theme', value: theme })
  }, [ready, theme, post])
  useEffect(() => {
    if (ready && snapshot?.startsWith(`${instance}:`)) post({ type: 'snapshot', requestId: snapshot })
  }, [ready, snapshot, instance, post])
  useEffect(() => {
    if (!ready) return
    for (const message of messages ?? []) {
      if (message.id <= delivered.current) continue
      delivered.current = message.id
      post(message.data)
    }
  }, [ready, messages, post])
  return (
    <View style={{ height, backgroundColor: theme['--background'] ?? 'transparent' }}>
      <SandboxFrame frame={frame} html={html} title={title} style={{ opacity: ready ? 1 : 0 }} />
    </View>
  )
}
