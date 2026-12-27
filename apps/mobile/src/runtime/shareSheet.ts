import * as Sharing from 'expo-sharing'

/**
 * Opens the system share sheet on a file this phone holds, false when it has none. What the system says when it
 * refuses names its own functions, so the person reads one plain line instead.
 */
export async function openShareSheet(uri: string, options: Sharing.SharingOptions): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false
  try {
    await Sharing.shareAsync(uri, options)
  } catch (error) {
    throw new Error('This file could not be shared. Try again.', { cause: error })
  }
  return true
}
