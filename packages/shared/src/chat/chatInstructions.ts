/** The most a chat's standing instructions hold. */
export const CHAT_INSTRUCTIONS_MAX = 16_000

/** Standing instructions as a chat carries them to the threads it starts. */
export interface InheritedInstructions {
  text: string
  /** The chat's title when it started the thread. */
  chat: string
  /** The paired host the chat is on, when the thread runs on another. */
  host?: string
}

/** What a chat or a thread says about its standing instructions. */
export interface InstructionsView {
  /** A chat's text as it is now, or the text a thread started with; empty when a chat has none. */
  text: string
  /** When a chat's text was last changed, and whether the person or its agent changed it. */
  updatedAt?: number
  by?: 'person' | 'agent'
  /** Where a thread's text came from; absent for a chat's own. */
  from?: { chat: string; host?: string }
}
