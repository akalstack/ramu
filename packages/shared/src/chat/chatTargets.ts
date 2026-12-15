import { CHANNEL_APP_NAMES, CHANNEL_KINDS, type ChannelKind, type ChatTarget } from '@ramu/shared/types/channels'

/** The shape of each app's chat ids, so a mistyped one is refused before anything is sent. */
const CHAT_IDS: Record<ChannelKind, Record<ChatTarget['kind'], RegExp>> = {
  telegram: { group: /^-\d{1,20}$/, direct: /^\d{1,20}$/ },
  discord: { group: /^\d{5,25}$/, direct: /^\d{5,25}$/ },
  slack: { group: /^[CGD][A-Z0-9]{2,30}$/, direct: /^[DUW][A-Z0-9]{2,30}$/ },
  whatsapp: { group: /^[\d-]{1,60}@g\.us$/, direct: /^\d{5,20}@(s\.whatsapp\.net|lid)$/ },
}

export const isChatId = ({ channel, kind, chatId }: Pick<ChatTarget, 'channel' | 'kind' | 'chatId'>): boolean =>
  CHAT_IDS[channel][kind].test(chatId)

/**
 * The apps that cannot list every chat a bot can write to, so an id may be typed for one of them: Telegram lists no
 * chats to bots, Discord lists no direct messages and WhatsApp no contacts. Slack lists them all.
 */
export const canEnterChatId = (channel: ChannelKind, kind: ChatTarget['kind']): boolean =>
  channel === 'telegram' || (channel !== 'slack' && kind === 'direct')

/** What to type for each app's chat id, a phrase to translate. */
export const CHAT_ID_HINTS: Partial<Record<ChannelKind, string>> = {
  telegram:
    'The chat’s numeric id; a group’s starts with a minus sign. The bot must be in the chat or have been messaged.',
  discord: 'The channel id of the direct message.',
  whatsapp: 'The phone number with its country code.',
}

/**
 * The target a typed id means. A WhatsApp phone number becomes its chat id, and a Telegram id that starts with a minus
 * sign is a group's.
 */
export function typedChatTarget(channel: ChannelKind, input: string): ChatTarget {
  const typed = input.trim()
  const phone = channel === 'whatsapp' && /^\+?[\d\s().-]+$/.test(typed) ? typed.replace(/\D/g, '') : ''
  return {
    channel,
    chatId: phone ? `${phone}@s.whatsapp.net` : typed,
    kind: channel === 'telegram' && typed.startsWith('-') ? 'group' : 'direct',
    name: typed,
  }
}

export const chatTargetKey = (target: Pick<ChatTarget, 'channel' | 'chatId'>): string =>
  `${target.channel}:${target.chatId}`

export const chatTargetTitle = (target: ChatTarget): string => `${CHANNEL_APP_NAMES[target.channel]} · ${target.name}`

/** The targets by app, each app's by name, keeping the chosen one listed while its app is away. */
export function targetsByApp(targets: ChatTarget[], chosen?: ChatTarget) {
  const all =
    chosen && !targets.some((target) => chatTargetKey(target) === chatTargetKey(chosen))
      ? [chosen, ...targets]
      : targets
  return CHANNEL_KINDS.map((channel) => ({
    channel,
    app: CHANNEL_APP_NAMES[channel],
    targets: all.filter((target) => target.channel === channel).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((group) => group.targets.length)
}
