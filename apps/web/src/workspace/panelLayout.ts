import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { DEFAULT_SIDEBAR_WIDTH, SIDEBAR_WIDTH_RANGE } from '@ramu/shared/types'
import { useDefaultLayout, useGroupRef, type Layout, type LayoutStorage } from 'react-resizable-panels'
import { ownHostId } from '../hosts'
import { deviceStorage } from '../deviceStorage'
import { clearOwnHostLayout, hostStorageFor } from '../hostStorage'

/**
 * Panel layouts are remembered per group and per set of visible panels (chat + editor,
 * chat + editor + terminal, ...), as proportions. Coming back to a combination restores
 * exactly what the user last left it at instead of recomputing from fixed pixel widths.
 */
export const PANEL_LAYOUT_PREFIX = 'ramu.layout.'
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

/** The width to store for a host's saved preference, or null when it is out of range. */
export function seedSidebarWidth(stored: number | null, preferred: number): number | null {
  return stored === null && parseSidebarWidth(String(preferred)) !== null ? preferred : null
}

/**
 * The shared sidebar width, live across windows. Until a width has been stored the host's saved preference applies,
 * and is then stored once. Later preference changes (another host's different value) never move it: the width belongs
 * to this computer, and Settings → reset layout sizes writes the stored value directly.
 */
export function useSidebarWidth(preferred: number): [number, (width: number) => void] {
  useState(dropRailFromSidebarWidth)
  const raw = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((key) => key === SIDEBAR_WIDTH_KEY && listener()),
    () => deviceStorage.getItem(SIDEBAR_WIDTH_KEY),
  )
  const stored = parseSidebarWidth(raw)
  useEffect(() => {
    const seed = seedSidebarWidth(stored, preferred)
    if (seed !== null) deviceStorage.setItem(SIDEBAR_WIDTH_KEY, String(seed))
  }, [stored, preferred])
  const set = useCallback((width: number) => deviceStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(width))), [])
  return [stored ?? preferred, set]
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

export function writeSize(key: string, value: number) {
  deviceStorage.setItem(PANEL_LAYOUT_PREFIX + key, String(value))
}
