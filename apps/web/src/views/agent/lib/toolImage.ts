import type { AgentContent } from '@ramu/shared/types'

export { isViewImageTool, toolImageName } from '@ramu/shared/chat/workRow'

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
}

/**
 * Some providers answer a Read of an image with text or nothing. The preview then comes from the file itself, which the
 * workspace serves under the same boundary as the explorer.
 */
export function readImageContent(path: string): AgentContent | undefined {
  const mimeType = IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? '']
  return mimeType ? { type: 'image', mimeType, uri: path, alt: basename(path) } : undefined
}
