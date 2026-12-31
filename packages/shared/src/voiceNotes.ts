/** What is downloaded before Ramu can write down voice notes, for the size shown beside the switch. */
export const VOICE_NOTES_BYTES = 577_000_000

/** Voice notes from chat apps on one host: whether Ramu writes them down, and how far the download it needs is. */
export interface VoiceNotesStatus {
  on: boolean
  /** `unsupported`: nothing published runs on this host. `missing`: not downloaded, or an update needs another download. */
  state: 'unsupported' | 'missing' | 'downloading' | 'ready'
  /** Bytes here of `total`, while it downloads. */
  received?: number
  total: number
  /** Why the last download stopped. */
  error?: string
  /** The language spoken in them, or `auto` to hear it from each. */
  language: string
}

/** Languages to choose from when hearing it goes wrong, by their own names; any other is still heard with Automatic. */
export const VOICE_NOTE_LANGUAGES: readonly { id: string; name: string }[] = [
  { id: 'ar', name: 'العربية' },
  { id: 'zh', name: '中文' },
  { id: 'nl', name: 'Nederlands' },
  { id: 'en', name: 'English' },
  { id: 'fr', name: 'Français' },
  { id: 'de', name: 'Deutsch' },
  { id: 'hi', name: 'हिन्दी' },
  { id: 'id', name: 'Bahasa Indonesia' },
  { id: 'it', name: 'Italiano' },
  { id: 'ja', name: '日本語' },
  { id: 'jw', name: 'Basa Jawa' },
  { id: 'ko', name: '한국어' },
  { id: 'ms', name: 'Bahasa Melayu' },
  { id: 'pt', name: 'Português' },
  { id: 'ru', name: 'Русский' },
  { id: 'es', name: 'Español' },
  { id: 'su', name: 'Basa Sunda' },
  { id: 'tl', name: 'Tagalog' },
  { id: 'ta', name: 'தமிழ்' },
  { id: 'th', name: 'ไทย' },
  { id: 'tr', name: 'Türkçe' },
  { id: 'vi', name: 'Tiếng Việt' },
]

export const VOICE_NOTES_HELP =
  'Ramu writes down voice notes from your chat apps on this host. The audio never goes to a speech service.'

/** What the switch's line says now, for both apps. */
export function voiceNotesLine(status: VoiceNotesStatus): { text: string; values?: Record<string, string> } {
  const size = { 0: String(Math.round(status.total / 1_000_000)) }
  if (status.state === 'unsupported') return { text: 'Voice notes can’t be written down on this host.' }
  if (status.state === 'downloading')
    return {
      text: 'Downloading, {0} of {1} MB',
      values: { 0: String(Math.floor((status.received ?? 0) / 1_000_000)), 1: size[0] },
    }
  if (status.error) return { text: status.error }
  if (status.state === 'ready') return { text: 'Uses {0} MB on this host.', values: size }
  return status.on
    ? { text: 'Needs a download of {0} MB before it works.', values: size }
    : { text: 'Turning it on downloads {0} MB once.', values: size }
}
