import type { useRouter } from 'expo-router'
import type { Chat } from './types'

/** Opens a chat's standing instructions, or the ones a thread started with. */
export const openInstructions = (router: { push: ReturnType<typeof useRouter>['push'] }, chat: Chat) =>
  router.push({
    pathname: '/instructions',
    params: { host: chat.computerId, thread: chat.taskId, readOnly: chat.instructions === 'started' ? '1' : '' },
  })
