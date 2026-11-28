import { createContext, use } from 'react'

/**
 * Whether another screen is over this one. Its working animations rest until it shows again, instead of drawing every
 * frame where nobody sees them. Outside a screen that says so, nothing is covered.
 */
export const ScreenCovered = createContext(false)

export const useScreenCovered = () => use(ScreenCovered)
