import { readUsageReveal, saveUsageReveal } from '../storage'
import { deviceFlag } from './deviceFlag'

// One value for every screen that names logins, so hiding them in Plan usage also hides them in Settings.
const reveal = deviceFlag(readUsageReveal, saveUsageReveal)

export const setUsageReveal = reveal.set

/** Whether login labels and emails are shown in plan usage on this phone. */
export const useUsageReveal = reveal.use
