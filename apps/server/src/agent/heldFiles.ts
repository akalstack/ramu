import { statSync } from 'node:fs'
import { extname, isAbsolute, relative } from 'node:path'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'
import type { AttachmentStore } from '../attachments'
import { resolveInRoot } from '../workspace/files'

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

/** Every attachment a thread holds: what was sent in it, and what it sent to a chat app. */
export const heldAttachments = (events: AgentEvent[]) =>
  events.flatMap((event) =>
    event.kind === 'user' ? (event.attachments ?? []) : event.kind === 'files-sent' ? event.files : [],
  )

/** Files a thread may hand to a tool: the attachments it holds, and files inside its folder. */
export class HeldFiles {
  constructor(
    private readonly events: (sessionId: string) => AgentEvent[],
    private readonly attachments: AttachmentStore,
  ) {}

  private held(sessionId: string, ref: string) {
    if (!heldAttachments(this.events(sessionId)).some((file) => file.id === ref))
      throw new Error('That attachment is not in this thread.')
    return this.attachments.get(ref)
  }

  /** An image, audio, video or model attachment this thread holds, for an artifact file filled from it. */
  file(sessionId: string, ref: string): { path: string; name: string; mimeType: string } {
    const attachment = this.held(sessionId, ref)
    if (!/^(image|audio|video|model)\//.test(attachment.mimeType))
      throw new Error(`${attachment.name} is not an image, audio, video or 3D model file.`)
    return { path: attachment.path, name: attachment.name, mimeType: attachment.mimeType }
  }

  /** An image this thread may use: an attachment it holds, or a PNG, JPEG, WebP or GIF file in its folder. */
  async image(session: AgentSessionInfo, ref: string): Promise<{ path: string; name: string }> {
    if (/^[a-f0-9-]{36}$/.test(ref)) {
      const attachment = this.held(session.id, ref)
      if (!attachment.mimeType.startsWith('image/')) throw new Error(`${attachment.name} is not an image.`)
      return { path: attachment.path, name: attachment.name }
    }
    const relativePath = isAbsolute(ref) ? relative(session.cwd, ref) : ref
    if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath))
      throw new Error(`${ref} is outside this thread's folder. Pass files inside it.`)
    const path = await resolveInRoot(session.cwd, relativePath)
    if (!statSync(path).isFile()) throw new Error(`${ref} is not a file.`)
    if (!IMAGE_EXTENSIONS.has(extname(path).toLowerCase()))
      throw new Error(`${ref} is not a PNG, JPEG, WebP or GIF image.`)
    if (statSync(path).size > 10 * 1024 * 1024) throw new Error(`${ref} is larger than 10 MB.`)
    return { path, name: relative(session.cwd, path) }
  }
}
