import { Fragment, useEffect, useSyncExternalStore } from 'react'
import { attachWindowViewer, closeWindowViewer, shownWindowViewer, subscribeWindowViewer } from './windowViewer'

/** Where the window draws an open picture or attachment viewer, apart from the conversation row it came from. */
export function WindowViewerLayer() {
  const shown = useSyncExternalStore(subscribeWindowViewer, shownWindowViewer)
  useEffect(() => attachWindowViewer(), [])
  return shown ? <Fragment key={shown.key}>{shown.view(closeWindowViewer)}</Fragment> : null
}
