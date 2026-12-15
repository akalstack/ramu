// A question typed as /btw in a thread, handed to the side chat that opens to ask it. Kept here rather than in the
// screen's route, which any `ramu://` link can fill in: a link must never ask an agent something on its own.
let waiting: { chatId: string; question: string } | null = null

export const handOverAside = (chatId: string, question: string) => {
  waiting = { chatId, question }
}

/** The question waiting for this thread's side chat, once. */
export function takeAside(chatId: string): string | undefined {
  if (waiting?.chatId !== chatId) return undefined
  const { question } = waiting
  waiting = null
  return question
}
