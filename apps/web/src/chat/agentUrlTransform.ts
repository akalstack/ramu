import { defaultUrlTransform } from 'react-markdown'
import { SKILL_REFERENCE_PREFIX, threadLinkTaskId } from '@ramu/shared/chat/chatReferences'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'

/** Keeps the links agent text may hold that Markdown's own check would drop: skills, threads and local files. */
export const agentUrlTransform = (url: string) =>
  url.startsWith(SKILL_REFERENCE_PREFIX) || threadLinkTaskId(url) || localFileLink(url) ? url : defaultUrlTransform(url)
