import { CHANNEL_APP_NAMES, type ChannelInfo, type ChannelKind, type ChannelReactions } from './types/channels'

// What setting up and running a chat app says on the desktop and the phone. Every text is a phrase to translate.

/** A token a set-up step asks for: the bot's, or Slack's app-level one beside it. */
export type ChatAppToken = 'token' | 'appToken'

export interface ChatAppStep {
  text: string
  /** The page the step happens on, and its button. */
  page?: { url: string; label: string }
  /** The token pasted in this step. */
  field?: { token: ChatAppToken; label: string }
  /** Slack's manifest, to copy in this step. */
  manifest?: true
}

export interface ChatAppCopy {
  /** What it takes, under the app's name while it is not set up. */
  about: string
  /** What to do before Ramu can sign in, in order; the code from your own account and a test message follow. */
  steps: readonly ChatAppStep[]
  /** Said to someone replacing a token the app refused. */
  newToken: string
  tokenCheck: string
  /** What a sender's ID is called in the app, and how one typed in is read. */
  userId: string
  idOf: (typed: string) => string | null
  send: string
  /** The button that opens the bot in the app. */
  openApp: string
  /** What it takes for the app to work in a group, beside allowing the group. */
  groups?: string
}

const numericId = (typed: string) => (/^\d{1,20}$/.test(typed.trim()) ? typed.trim() : null)

export const CHAT_APPS: Record<ChannelKind, ChatAppCopy> = {
  telegram: {
    about: 'A bot you make with @BotFather',
    steps: [
      {
        text: 'Message @BotFather in Telegram, send /newbot and answer its questions.',
        page: { url: 'https://t.me/BotFather', label: 'Open @BotFather' },
      },
      { text: 'Paste the token it gives you.', field: { token: 'token', label: 'Bot token' } },
    ],
    newToken: 'Send /token to @BotFather, pick your bot and paste the new token.',
    tokenCheck: 'The token is checked with Telegram, kept in this host’s credential store and never shown again.',
    userId: 'Telegram user ID',
    idOf: numericId,
    send: 'Send this code to {0} from your own Telegram account:',
    openApp: 'Open in Telegram',
    groups: 'For Ramu to read the messages before it is called, send /setprivacy to @BotFather and turn privacy off.',
  },
  discord: {
    about: 'A bot you add to your server',
    steps: [
      {
        text: 'In the Discord Developer Portal, make an application and open Bot.',
        page: { url: 'https://discord.com/developers/applications', label: 'Open the Developer Portal' },
      },
      { text: 'Turn on Message Content Intent there.' },
      { text: 'Choose Reset Token and paste the token here.', field: { token: 'token', label: 'Bot token' } },
    ],
    newToken: 'In the Discord Developer Portal, open Bot, choose Reset Token and paste the new token.',
    tokenCheck: 'The token is checked with Discord, kept in this host’s credential store and never shown again.',
    userId: 'Discord user ID',
    idOf: numericId,
    send: 'Add the bot to a server you are in, then send it this code in a direct message from your own Discord account ({0}):',
    openApp: 'Add to a server',
  },
  slack: {
    about: 'An app in your Slack workspace',
    steps: [
      {
        text: 'In Slack’s app settings, choose Create New App → From a manifest, pick your workspace and paste this manifest.',
        page: { url: 'https://api.slack.com/apps?new_app=1', label: 'Open Slack apps' },
        manifest: true,
      },
      {
        text: 'Install the app to the workspace, then copy the Bot User OAuth Token from OAuth & Permissions.',
        field: { token: 'token', label: 'Bot token (xoxb-…)' },
      },
      {
        text: 'Under Basic Information, make an app-level token with connections:write.',
        field: { token: 'appToken', label: 'App-level token (xapp-…)' },
      },
    ],
    newToken: 'Paste a new one for the token Slack refused. Leave the other empty to keep it.',
    tokenCheck: 'The tokens are checked with Slack, kept in this host’s credential store and never shown again.',
    userId: 'Slack member ID',
    idOf: (typed) => (/^[UW][A-Z0-9]{2,20}$/.test(typed.trim()) ? typed.trim() : null),
    send: 'Send this code to {0} in a direct message from your own Slack account:',
    openApp: 'Open in Slack',
  },
  whatsapp: {
    about: 'A separate number, linked as a device',
    steps: [{ text: 'Have the phone of a separate number at hand. Ramu links to it the way WhatsApp Web does.' }],
    newToken: '',
    tokenCheck: 'The device’s keys stay on this host and are deleted when you unlink it.',
    userId: 'Phone number with country code',
    idOf: (typed) => {
      const digits = typed.replace(/[\s()+.-]/g, '')
      return /^\d{6,20}$/.test(digits) ? digits : null
    },
    send: 'Send this code to {0} from your own WhatsApp:',
    openApp: 'Open in WhatsApp',
  },
}

export const WHATSAPP_WARNING =
  'WhatsApp’s terms do not allow linking an automated device, and WhatsApp can ban the number. Use a separate number, never your own.'
export const WHATSAPP_SCAN =
  'On the separate number’s phone, open WhatsApp → Settings → Linked devices → Link a device, and scan this code. It changes every little while until it is scanned.'

/** What the row's one button does: open its settings, finish or start setting it up, sign in again, or connect again. */
export type ChatAppAction = 'open' | 'set-up' | 'finish' | 'sign-in' | 'retry'
export const CHAT_APP_ACTION: Record<ChatAppAction, string> = {
  open: 'Open',
  'set-up': 'Set up',
  finish: 'Finish set-up',
  'sign-in': 'Sign in again',
  retry: 'Try again',
}

export interface ChatAppState {
  text: string
  values?: Record<string, string>
  /** The app's own words for what went wrong and what to do. */
  detail?: string
  tone: 'ok' | 'quiet' | 'bad'
  action: ChatAppAction
}

/** How a chat app stands, in plain words, with the one thing to do about it; null is an app nobody linked yet. */
export function chatAppState(channel: ChannelInfo | null): ChatAppState {
  if (!channel) return { text: 'Not set up', tone: 'quiet', action: 'set-up' }
  const account = { 0: channel.account }
  if (!channel.account)
    return channel.state === 'error' && !channel.qr
      ? { text: 'Not connected', ...(channel.error ? { detail: channel.error } : {}), tone: 'bad', action: 'retry' }
      : { text: 'Waiting for its code to be scanned', tone: 'quiet', action: 'finish' }
  if (channel.needsToken || channel.qr)
    return {
      text: 'Needs sign-in',
      ...(channel.error ? { detail: channel.error } : {}),
      tone: 'bad',
      action: 'sign-in',
    }
  if (channel.state === 'error')
    return { text: 'Not connected', ...(channel.error ? { detail: channel.error } : {}), tone: 'bad', action: 'retry' }
  if (!channel.owner)
    return { text: '{0} waits for the code from you', values: account, tone: 'quiet', action: 'finish' }
  if (channel.state === 'connecting')
    return { text: 'Connecting as {0}…', values: account, tone: 'quiet', action: 'open' }
  return { text: 'Connected as {0}', values: account, tone: 'ok', action: 'open' }
}

type Said = { text: string; values?: Record<string, string> }

/**
 * What an app's row says under its name. One nobody linked says only what it is, since its Set up button says the rest;
 * a device that can't set it up reads that it is not.
 */
export function chatAppLines(channel: ChannelInfo | null, kind: ChannelKind, canSetUp: boolean): Said[] {
  const state = chatAppState(channel)
  if (!channel) return [{ text: canSetUp ? CHAT_APPS[kind].about : state.text }]
  return [state, ...(channel.owner ? [whoCanWrite(channel)] : [])]
}

/** Who may write to a chat app, in one line. */
export function whoCanWrite(channel: Pick<ChannelInfo, 'owner' | 'canAsk' | 'groups'>): {
  text: string
  values?: Record<string, string>
} {
  const people = channel.canAsk.length
  const groups = channel.groups.length
  const values = { 0: String(people), 1: String(groups) }
  if (!channel.owner)
    return people
      ? { text: 'People you allowed can write to it: {0}.', values }
      : { text: 'Nobody can write to it yet.' }
  if (!people)
    return groups
      ? { text: 'Only you can write to it, also in groups: {1}.', values }
      : { text: 'Only you can write to it.' }
  if (!groups) return { text: 'You can write to it, and people you allowed: {0}.', values }
  return { text: 'You can write to it, and people you allowed: {0}. Also in groups: {1}.', values }
}

/** What each sender gets, said beside their name. */
export const OWNER_RIGHTS = 'Everything you can do in Ramu. Each conversation has its own thread.'
export const CAN_ASK_RIGHTS = 'Answers and read-only work. Anything that would change something asks you first.'
export const GROUP_RIGHTS = 'Answers the people above when they mention Ramu or reply to it.'
export const IGNORED_RIGHTS = 'Messages this week without a reply: {0}'

/** The question an app is unlinked with: what goes and what stays. */
export function unlinkQuestion(channel: Pick<ChannelInfo, 'kind' | 'account'>): {
  title: string
  body: string
  values: Record<string, string>
} {
  return {
    title: 'Unlink {0}?',
    body:
      channel.kind === 'whatsapp'
        ? 'Ramu signs out of {1} and stops answering there. Who can write, the groups and the limit are forgotten. Your conversations stay in Ramu.'
        : 'Ramu stops answering as {1} and deletes its token. Who can write, the groups and the limit are forgotten. Your conversations stay in Ramu.',
    values: { 0: CHANNEL_APP_NAMES[channel.kind], 1: channel.account || CHANNEL_APP_NAMES[channel.kind] },
  }
}

/** Creates the Slack app Ramu needs in one step: the scopes to read and answer, its events, buttons and Socket Mode. */
export const SLACK_MANIFEST = JSON.stringify(
  {
    display_information: { name: 'Ramu' },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: 'Ramu', always_online: true },
    },
    oauth_config: {
      scopes: {
        bot: [
          'app_mentions:read',
          'channels:history',
          'channels:read',
          'chat:write',
          'files:read',
          'files:write',
          'groups:history',
          'groups:read',
          'im:history',
          'im:read',
          'mpim:history',
          'mpim:read',
          'reactions:read',
          'reactions:write',
          'users:read',
        ],
      },
    },
    settings: {
      event_subscriptions: {
        bot_events: [
          'app_mention',
          'message.channels',
          'message.groups',
          'message.im',
          'message.mpim',
          'reaction_added',
        ],
      },
      interactivity: { is_enabled: true },
      org_deploy_enabled: false,
      socket_mode_enabled: true,
      token_rotation_enabled: false,
    },
  },
  null,
  2,
)

export const REACTION_LABELS: Record<ChannelReactions, string> = {
  status: 'Status only',
  person: 'Like a person',
  off: 'Off',
}
export const REACTIONS_HELP =
  'Status only marks a message while Ramu works on it. Like a person also answers a “thanks” with a reaction instead of a message.'
