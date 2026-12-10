/**
 * What a chat's agent ends a report turn with when the report needs nothing from the person: the host drops that
 * message, so the chat keeps only the report's card and a chat app is sent nothing.
 */
export const QUIET_REPLY = '(quiet)'

/** The whole final message is `(quiet)`, alone. */
export const isQuietReply = (text: string): boolean => text.trim().toLowerCase() === QUIET_REPLY
