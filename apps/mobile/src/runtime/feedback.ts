// What a tap that has nothing of its own to show for it says when it worked or failed. A control that already changes
// (a copy button that turns into "Copied", a sheet with its own error) needs none of this.
import * as Clipboard from 'expo-clipboard'
import { Linking, Share, type ShareContent } from 'react-native'
import { showError, showToast } from './toast'

/** Says why something the person just did failed, however recently the same thing failed before. */
export const failed = (error: unknown) =>
  showError(error instanceof Error ? error.message : String(error), { again: true })

export const copyText = (text: string): Promise<void> =>
  Clipboard.setStringAsync(text).then(() => showToast('copied', undefined, { success: true }), failed)

/** Opens a link in whatever handles it; iOS and Android reject one that nothing does. */
export const openLink = (url: string): Promise<void> =>
  Linking.openURL(url).then(
    () => {},
    () => showError('linkNotOpened', { again: true }),
  )

/** The share sheet shows its own result; only failing to open it needs saying. */
export const shareContent = (content: ShareContent): Promise<void> => Share.share(content).then(() => {}, failed)
