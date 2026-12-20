import { lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'

const waiting: (() => Promise<unknown>)[] = []

/** Has `load` run once the app is on screen, so code no first screen needs is neither waited for then nor at first use. */
export function loadLater(load: () => Promise<unknown>) {
  waiting.push(load)
}

const idle = () =>
  new Promise<void>((resolve) => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 2_000 })
    else setTimeout(resolve, 200)
  })

/** Loads everything left for later, one piece per idle moment, so none of it holds up what the person is doing. */
export async function loadWaiting() {
  for (let load = waiting.shift(); load; load = waiting.shift()) {
    await idle()
    // Whoever needs it asks for it again and reports why it cannot load.
    await load().catch(() => {})
  }
}

/**
 * A view whose code loads after the app has started. It is normally here before anyone opens it and then draws at once,
 * as an ordinary component does; opened sooner, it draws `fallback` until it is.
 */
export function deferredView<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  fallback: ReactNode = null,
): ComponentType<Props> {
  let loaded: ComponentType<Props> | undefined
  const read = () => load().then((view) => (loaded = view))
  const Pending = lazy(() => read().then((view) => ({ default: view })))
  loadLater(read)
  return function DeferredView(props: Props) {
    // Kept for as long as it is mounted: changing it when the code arrives would start the view over.
    const [View] = useState<ComponentType<Props>>(() => loaded ?? (Pending as unknown as ComponentType<Props>))
    return (
      <Suspense fallback={fallback}>
        <View {...props} />
      </Suspense>
    )
  }
}
