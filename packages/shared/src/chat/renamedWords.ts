/** Kept on the device once the person has read that the two names changed. */
export const RENAMED_WORDS_KEY = 'ramu.renamed-words'
/** The one line that says it, shown above the list of conversations and threads until it is dismissed. */
export const RENAMED_WORDS = 'Chats are now called Projects, and your code folders are called Repositories.'

/** The first moment a new copy of Ramu knows only the new names. */
const RENAMED_AT = Date.UTC(2026, 11, 26)

/** Whether to say it: only to somebody whose threads are older than the new names, until they dismiss it. */
export const tellsRenamedWords = (dismissed: boolean, threads: readonly { createdAt: number }[]): boolean =>
  !dismissed && threads.some((thread) => thread.createdAt < RENAMED_AT)
