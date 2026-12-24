import { saveContentInBrowser } from './saveInBrowser'

/** Saves a host file's text through the browser's own downloads. */
export async function shareDownloadedFile(name: string, content: string): Promise<boolean> {
  saveContentInBrowser(content, name, 'text/plain')
  return true
}
