import { createContext } from 'react'
import type { RowVisibility } from '../runtime/rowVisibility'
/** The transcript's native viewability and screen focus; kept-mounted rows must not keep executing. */
export const InteractiveVisibility = createContext(true)
/** The rows of the thread a card is in, to tell being scrolled away from the thread being left; none elsewhere. */
export const ThreadRows = createContext<RowVisibility | null>(null)
