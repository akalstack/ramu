import type { ExportedFile } from '@ramu/shared/interactiveExport'
import { saveContentInBrowser } from '../runtime/saveInBrowser'

export async function shareFile(file: ExportedFile) {
  const content =
    file.encoding === 'base64' ? Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)) : file.content
  saveContentInBrowser(content, file.name, file.mimeType)
}
