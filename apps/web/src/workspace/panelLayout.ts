import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import { DEFAULT_SIDEBAR_WIDTH, SIDEBAR_WIDTH_RANGE } from '@ramu/shared/types'
import {
  useDefaultLayout,
  useGroupRef,
  type Layout,
  type LayoutStorage,
  type PanelImperativeHandle,
} from 'react-resizable-panels'
import { ownHostId } from '../hosts'
import { deviceStorage } from '../deviceStorage'
import { clearOwnHostLayout, hostStorageFor } from '../hostStorage'
import { sizeClass, type SizeClass } from './paneSizes'

/**
 * Panel layouts are remembered per group and per set of visible panels (chat + editor,
 * chat + editor + terminal, ...), as proportions. Coming back to a combination restores
 * exactly what the user last left it at instead of recomputing from fixed pixel widths.
 */
const PANEL_LAYOUT_PREFIX = 'ramu.layout.'
/** Device-wide, like the sidebar width: the group layouts here (Source Control's panes) look the same in every host's window. */
const storage: LayoutStorage = {
  getItem: (key) => deviceStorage.getItem(PANEL_LAYOUT_PREFIX + key),
  setItem: (key, value) => deviceStorage.setItem(PANEL_LAYOUT_PREFIX + key, value),
}
/** The shell's sidebar width, shared by every host's window. `preferences.sidebarWidth` is only its starting value. */
export const SIDEBAR_WIDTH_KEY = 'ramu.sidebar-width'

/** Parses a stored sidebar width; anything outside the allowed range counts as unset. */
export function parseSidebarWidth(raw: string | null): number | null {
  const value = raw === null ? NaN : Number(raw)
  return Number.isInteger(value) && value >= SIDEBAR_WIDTH_RANGE[0] && value <= SIDEBAR_WIDTH_RANGE[1] ? value : null
}

const ONE_COLUMN_KEY = 'ramu.sidebar-one-column'
/** The icon rail a stored width used to include beside the list. */
const FORMER_RAIL_WIDTH = 52

/**
 * A width saved while the sidebar had an icon rail loses the rail's share once, so the list keeps the width the person
 * gave it and the workspace gets the rest.
 */
export function dropRailFromSidebarWidth() {
  if (deviceStorage.getItem(ONE_COLUMN_KEY)) return
  deviceStorage.setItem(ONE_COLUMN_KEY, '1')
  const stored = parseSidebarWidth(deviceStorage.getItem(SIDEBAR_WIDTH_KEY))
  if (stored !== null)
    deviceStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.max(SIDEBAR_WIDTH_RANGE[0], stored - FORMER_RAIL_WIDTH)))
}

/** What the sidebar was without a choice of the person's, in earlier versions and with the icon rail taken out. */
const FORMER_SIDEBAR_DEFAULTS = [DEFAULT_SIDEBAR_WIDTH, 340, 312, 260]

/** The width to store for a host's saved preference, or null when it is out of range or was never chosen. */
export function seedSidebarWidth(stored: number | null, preferred: number): number | null {
  if (stored !== null || FORMER_SIDEBAR_DEFAULTS.includes(preferred)) return null
  return parseSidebarWidth(String(preferred))
}

/** The size the window has now. One answer for every pane, so they all change over together. */
let windowSize = sizeClass(typeof window === 'undefined' ? 0 : window.innerWidth)
function subscribeWindowSize(listener: () => void) {
  window.addEventListener('resize', listener)
  return () => window.removeEventListener('resize', listener)
}
const readWindowSize = () => (windowSize = sizeClass(window.innerWidth, windowSize))
export const useSizeClass = () => useSyncExternalStore(subscribeWindowSize, readWindowSize)

const AUTOMATIC = 'auto'
const paneKey = (id: string, size: SizeClass) => `${PANEL_LAYOUT_PREFIX}${id}.${size}`

/**
 * The size the person dragged a pane to in windows of this size, or null for the automatic one. `former` is a size
 * saved before window sizes were told apart: it applies to each until the person changes it there.
 */
export function readPaneSize(id: string, size: SizeClass, former: number | null): number | null {
  const saved = deviceStorage.getItem(paneKey(id, size))
  if (saved === AUTOMATIC) return null
  const own = Number(saved)
  return own > 0 ? own : former
}

/** Keeps a dragged size for windows of this size; null goes back to the automatic one. */
export function writePaneSize(id: string, size: SizeClass, value: number | null) {
  deviceStorage.setItem(paneKey(id, size), value === null ? AUTOMATIC : String(value))
}

/** A size saved before window sizes were told apart; the default it had then was no choice of the person's. */
export function formerSize(id: string, formerDefault: number, host?: string): number | null {
  const former = readSize(id, formerDefault, host)
  return former === formerDefault ? null : former
}

/** `readPaneSize` for the size the window has now, live across windows, and what keeps a new one. */
function usePaneSize(id: string, readFormer: () => number | null) {
  const size = useSizeClass()
  const chosen = useSyncExternalStore(deviceStorage.subscribe, () => readPaneSize(id, size, readFormer()))
  const set = useCallback((value: number | null) => writePaneSize(id, size, value), [id, size])
  return [chosen, set] as const
}

/** The width the person dragged a list to, or null for its automatic width. */
export const useListSize = (id: string, formerDefault: number) => usePaneSize(id, () => formerSize(id, formerDefault))

/**
 * The sidebar width the person chose, or null for the automatic one. A width saved before window sizes were told
 * apart applies to each; until there is one the host's saved preference is stored once. Later preference changes
 * (another host's different value) never move it: the width belongs to this computer.
 */
export function useSidebarWidth(preferred: number) {
  useState(dropRailFromSidebarWidth)
  const stored = () => parseSidebarWidth(deviceStorage.getItem(SIDEBAR_WIDTH_KEY))
  useEffect(() => {
    const seed = seedSidebarWidth(stored(), preferred)
    if (seed !== null) deviceStorage.setItem(SIDEBAR_WIDTH_KEY, String(seed))
  }, [preferred])
  return usePaneSize('sidebar', () => {
    const former = stored() ?? preferred
    return FORMER_SIDEBAR_DEFAULTS.includes(former) ? null : former
  })
}

/**
 * Keeps a panel of a resizable group at `width` while it is `shown`: the automatic width follows the window, a reset or
 * another window's drag applies at once, and a panel that comes back does not take the width it left with.
 */
export function usePanelWidth(panel: RefObject<PanelImperativeHandle | null>, width: number, shown: boolean) {
  useLayoutEffect(() => {
    if (!shown) return
    // Still before paint, but after the group has taken a panel that joins it or a new limit. The panel's measured
    // width is no guide here: until the group has seen the window's new size it is still a share of it.
    queueMicrotask(() => {
      if (panel.current && !panel.current.isCollapsed()) panel.current.resize(width)
    })
  }, [panel, width, shown])
}

let epoch = 0
const listeners = new Set<() => void>()

/** Groups remount with this as their key after a reset, so they re-read the now-empty storage. */
export function useLayoutEpoch() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => epoch,
  )
}

/** Puts every pane back to its automatic size, in every window size. */
export function resetPanelLayouts() {
  for (const key of deviceStorage.keys(PANEL_LAYOUT_PREFIX)) deviceStorage.removeItem(key)
  deviceStorage.setItem(SIDEBAR_WIDTH_KEY, String(DEFAULT_SIDEBAR_WIDTH))
  clearOwnHostLayout()
  epoch++
  listeners.forEach((listener) => listener())
}

/** Read the layout for the current panel combination. Callers remount the split shell
 * when its panels change, keeping view contents mounted in their own portal hosts. */
export function usePanelLayout(id: string, panelIds: string[], fallback: (panelIds: string[]) => Layout) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id,
    panelIds,
    storage,
    onlySaveAfterUserInteractions: true,
  })
  const group = useGroupRef()
  const wanted = defaultLayout ?? fallback(panelIds)
  const size = (panel: string) => {
    const value = wanted[panel]
    return value === undefined ? undefined : `${value}%`
  }
  return { groupRef: group, defaultLayout: wanted, onLayoutChanged, size }
}

/**
 * A single layout size (a split share) remembered across launches. It belongs to this computer's screen, so it is
 * stored device-wide and never follows the active host; a value an older version saved under a host is still read.
 */
export function readSize(key: string, fallback: number, host = ownHostId()) {
  const positive = (raw: string | null) => {
    const value = Number(raw)
    return raw !== null && Number.isFinite(value) && value > 0 ? value : null
  }
  return (
    positive(deviceStorage.getItem(PANEL_LAYOUT_PREFIX + key)) ??
    positive(hostStorageFor(host).getItem(PANEL_LAYOUT_PREFIX + key)) ??
    fallback
  )
}
