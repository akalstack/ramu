import { useSyncExternalStore } from 'react'
import { shownWriteStore } from '@ramu/shared/shownWrites'

/** What was just done on a pull request on this phone, shown on every screen until a read has it. */
export const shownWrites = shownWriteStore()

export const useShownWrites = () => useSyncExternalStore(shownWrites.subscribe, shownWrites.all, shownWrites.all)
