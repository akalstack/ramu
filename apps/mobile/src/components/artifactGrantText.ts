import type { ArtifactCapability, ArtifactInfo } from '@ramu/shared/artifacts'
import type { useSay } from '../i18n'

/** What a capability does, in the words the grant sheet and settings use. */
export function grantText(say: ReturnType<typeof useSay>, name: ArtifactCapability, page: ArtifactInfo): string {
  const c = page.capabilities
  switch (name) {
    case 'records':
      return say('Keeps records on this host: {list}', { list: Object.keys(c.records ?? {}).join(', ') })
    case 'ai':
      return say('Uses a model on this host: {purpose}. The model sees only what the artifact sends it.', {
        purpose: c.ai?.purpose ?? '',
      })
    case 'camera':
      return say('Uses photos you choose: {purpose}', { purpose: c.camera?.purpose ?? '' })
    case 'notify':
      return say('Sends notifications: {purpose}. Their text reaches your phone through its push service.', {
        purpose: c.notify?.purpose ?? '',
      })
    case 'folder':
      return say('Reads one repository folder: {path}', { path: c.folder?.path ?? '' })
    case 'ramu':
      return say('Reads what you see in Ramu, read-only: {purpose}', { purpose: c.ramu?.purpose ?? '' })
    case 'mail':
      return say(
        'Reads your mail, read-only: {purpose}. It sees senders, subjects and snippets, and a message’s text when it opens one; it never sends.',
        { purpose: c.mail?.purpose ?? '' },
      )
    case 'calendar':
      return say('Reads your calendar events, read-only: {purpose}', { purpose: c.calendar?.purpose ?? '' })
  }
}
