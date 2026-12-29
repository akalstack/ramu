import { createContext } from 'react'
import { createShownButtons, type ShownButtons } from '@ramu/shared/chat/shownButtons'

/** The commands of one conversation whose rows carry "Run in background", which its end line then leaves to them. */
export const RowButtons = createContext<ShownButtons>(createShownButtons())
