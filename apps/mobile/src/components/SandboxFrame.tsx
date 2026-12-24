import { createElement, useEffect, type CSSProperties, type RefObject } from 'react'

/**
 * A document Ramu did not write itself, or that needs scripts of its own (an artifact, the terminal), in a browser. This
 * page's content policy allows no inline script and a `srcdoc` would inherit it, so the document goes into `/frame.html`,
 * which is served with a policy that gives it no origin and no way to this page but messages. What a document may load is
 * its own policy's to say, as in the apps, and this page's `frame-src` keeps it from going anywhere else.
 */
export function SandboxFrame({
  frame,
  html,
  title,
  style,
}: {
  frame: RefObject<HTMLIFrameElement | null>
  html: string
  title: string
  style?: CSSProperties
}) {
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data !== 'ramu-frame-ready') return
      frame.current?.contentWindow?.postMessage({ ramuFrame: html }, '*')
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [frame, html])
  // A new document is a new frame, so nothing of the one before it stays.
  return createElement('iframe', {
    key: html,
    ref: frame,
    title,
    src: '/frame.html',
    sandbox: 'allow-scripts',
    referrerPolicy: 'no-referrer',
    style: { border: 0, width: '100%', height: '100%', ...style },
  })
}
