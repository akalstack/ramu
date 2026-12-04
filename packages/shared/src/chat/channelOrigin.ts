import type { MessageOrigin } from '../types/agent'

type Say = (text: string, values?: Record<string, string>) => string

/** Who wrote a message that came from a chat app, as its card in the chat names them: "Budi in Team on Telegram". */
export function channelOriginTitle(from: Extract<MessageOrigin, { kind: 'channel-message' }>, say: Say): string {
  return from.conversation
    ? say('{0} in {1} on {2}', { '0': from.sender, '1': from.conversation, '2': from.channel })
    : say('{0} on {1}', { '0': from.sender, '1': from.channel })
}
