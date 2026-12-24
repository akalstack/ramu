/** Asks the window to close what is drawn over it, as something is about to open underneath. */
export const NAVIGATE_EVENT = 'ramu:navigate'

/** Closes Settings, Usage, search and any other page drawn over the window, for what opens next to be seen. */
export const closeOverlays = () => window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT))
