/**
 * A link to the main chat. Phones open it with their own router (the topic screen's `everything` key); the desktop app
 * takes it as an app link and opens this host's main chat.
 */
export const MAIN_CHAT_LINK = 'ramu://topic/everything'

/** Whether `link` opens the main chat. */
export const isMainChatLink = (link: string) => /^ramu:\/\/topic\/everything\/?(?:[?#]|$)/i.test(link)
