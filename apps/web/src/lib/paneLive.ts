import { useContext } from 'react'
import { stableContext } from './stableContext'

/** Whether the pane around this is on screen; `HeldWorkspaceStore` sets it for a pane kept behind another. */
export const PaneLiveCtx = stableContext('PaneLive', true)

/** Whether the pane around this is on screen, for what is read again on a timer and for areas that move the window. */
export const usePaneLive = () => useContext(PaneLiveCtx)
