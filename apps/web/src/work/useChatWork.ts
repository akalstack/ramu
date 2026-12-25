import { useMemo } from 'react'
import { threadBoardGroup } from '@ramu/shared/chat/threadBoard'
import { ownHostId } from '../hosts'
import { ramuHosts } from '../navigation/hostGroups'
import { hostRows } from '../sidebar/hostRows'
import { useComputers } from '../workspace/computers'
import { useHostOverviews } from '../workspace/hostOverview'
import { useWorkspacesOf } from '../workspace/workspace'
import { chatWork, type ChatWork, type HostTasks } from './chatWork'

/** The last answer, shared by every view that asks about the same threads. */
let last: { hosts: readonly HostTasks[]; work: ChatWork } | null = null
function sharedChatWork(hosts: readonly HostTasks[]): ChatWork {
  if (
    last?.hosts.length === hosts.length &&
    last.hosts.every(([host, tasks], index) => hosts[index]![0] === host && hosts[index]![1] === tasks)
  )
    return last.work
  last = { hosts, work: chatWork(hosts) }
  return last.work
}

/** Every paired host's `chatWork`: from its store once loaded, else from its last known overview. */
export function useChatWork(): ChatWork {
  const hosts = ramuHosts(useComputers()?.computers ?? [], ownHostId()).map((computer) => computer.id)
  const stores = useWorkspacesOf(hosts)
  const overviews = useHostOverviews(hosts, (id) => !!stores[hosts.indexOf(id)])
  return sharedChatWork(
    hosts.map((host, index) => [host, hostRows({ store: stores[index] ?? null, overview: overviews[index] }).tasks]),
  )
}

/** Whether any of a chat's threads asks the person something, waits for an approval or failed. */
export function useChatNeedsPerson(work: ChatWork, host: string, chatId: string | null): boolean {
  return useMemo(
    () => !!chatId && work.of(host, chatId).some(({ task }) => threadBoardGroup(task, task.goalState) === 'needs-you'),
    [work, host, chatId],
  )
}
