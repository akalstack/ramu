import { createContext } from 'react'

/** Whether the transcript around this is on screen; a thread left stays mounted, hidden. */
export const TranscriptShown = createContext(true)
