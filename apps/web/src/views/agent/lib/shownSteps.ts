import { createContext } from 'react'
import { createShownSteps, type ShownSteps } from '@ramu/shared/chat/shownSteps'

/** The steps of one conversation that have a row on the page, which its end line then leaves to them. */
export const ShownRows = createContext<ShownSteps>(createShownSteps())
