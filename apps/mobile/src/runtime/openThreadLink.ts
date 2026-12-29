import type { useRouter } from 'expo-router'
import { threadListOptions } from '@ramu/shared/doneThreads'
import { deletedThread, findThreadHost } from '@ramu/shared/threadHosts'
import { showError, showProgress } from './toast'
import type { Store } from './store'

/**
 * Opens the thread a link in a message names. A thread the phone holds opens at once; any other is looked for on the
 * message's host, then the other paired ones, since an agent may name a thread it started on a linked host. `say`
 * words why nothing opened.
 */
export function openThreadLink(
  store: () => Pick<Store, 'chats' | 'computers' | 'invoke' | 'resolveChat'>,
  router: Pick<ReturnType<typeof useRouter>, 'push'>,
  computerId: string,
  taskId: string,
  say: (text: string) => string,
): void {
  const open = (host: string) =>
    router.push({ pathname: '/chat/[id]', params: { id: store().resolveChat(host, taskId) } })
  const { chats, computers } = store()
  const held =
    chats.find((chat) => chat.taskId === taskId && chat.computerId === computerId) ??
    chats.find((chat) => chat.taskId === taskId)
  if (held) return open(held.computerId)
  const hosts = [...computers]
    .filter((computer) => computer.status !== 'revoked')
    .sort((a, b) => Number(b.id === computerId) - Number(a.id === computerId))
    .map((computer) => ({ id: computer.id, reachable: computer.status === 'online' }))
  const looking = findThreadHost(
    hosts,
    async (host) =>
      (await store().invoke(host, 'tasks.list', { ...threadListOptions([taskId]), recentDone: 0 })).some(
        (task) => task.id === taskId,
      ),
    async () => !!(await deletedThread((method, id) => store().invoke(computerId, method, id), taskId)),
  )
  void showProgress(say('Opening…'), looking).then((found) => {
    if (typeof found === 'object') open(found.host)
    else
      showError(
        say(found === 'deleted' ? 'This thread was deleted.' : 'No host that can be reached has this thread.'),
        { again: true },
      )
  })
}
