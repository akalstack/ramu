import { File, Paths } from 'expo-file-system'
import { openShareSheet } from './shareSheet'

/**
 * Hands the system share sheet a downloaded copy of a host file. The sheet receives this device's copy, never the
 * host path. A single replaceable cache file per name avoids accumulating one export per shared file.
 */
export async function shareDownloadedFile(name: string, content: string): Promise<boolean> {
  const safe = name.replace(/[^\w.-]+/g, '_').slice(-120) || 'file'
  const file = new File(Paths.cache, `ramu-share-${safe}`)
  if (file.exists) file.delete()
  file.create()
  await file.write(content)
  return openShareSheet(file.uri, { dialogTitle: name })
}
