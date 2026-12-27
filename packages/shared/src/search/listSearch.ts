/** The most entries a list to pick from shows without a search field, on the desktop and the phone. */
const PLAIN_LIST = 7

/** Whether a list to pick from is long enough for a search field. */
export const listHasSearch = (entries: number): boolean => entries > PLAIN_LIST
