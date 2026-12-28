import { createContext, useContext } from 'react'

/**
 * Whether the thread pane something is drawn in is on screen. Hidden panes stay mounted so a thread opens at once, and
 * whatever ticks in them stops meanwhile: with several threads at work, clocks nobody sees kept the window busy.
 */
export const PaneShown = createContext(true)
export const usePaneShown = () => useContext(PaneShown)

/** Said on the window with the pane's element once it stands beside its project. */
export const PANE_MOVED = 'ramu:pane-moved'
