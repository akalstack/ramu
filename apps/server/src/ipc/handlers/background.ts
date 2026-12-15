import { z } from 'zod'
import type { BackgroundActivity } from '@ramu/shared/chat/activity'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'
import { hasV1Copy, removeV1Copy } from '../../v1Profile'

/** Background work the app reports on: activity, app updates, keep-awake and notices. */
export const registerBackgroundHandlers: RegisterHandlers = ({
  activity,
  updates,
  awake,
  memory,
  learning,
  notices,
  noticeFixes,
  resources,
  storage,
  servers,
  hostUpdates,
  host,
}) => ({
  'resources.snapshot': {
    args: z.tuple([]),
    run: () => {
      if (!resources) throw new Error('Resources are not available on this host.')
      return resources.snapshot()
    },
  },
  'servers.list': {
    args: z.tuple([id.optional()]),
    run: (taskId?: string) => servers?.list(taskId) ?? [],
  },
  'servers.stop': {
    args: z.tuple([id, z.number().int().positive(), z.number().int().min(1).max(65535)]),
    run: (taskId: string, pid: number, port: number) => {
      if (!servers) throw new Error('Servers are not available on this host.')
      return servers.stop(taskId, pid, port)
    },
  },
  'servers.leftovers': { args: z.tuple([]), run: () => servers?.leftovers() ?? [] },
  'servers.stopLeftover': {
    // A container has no process here: its pid is 0 and its id follows.
    args: z.union([
      z.tuple([z.number().int().positive()]),
      z.tuple([z.literal(0), z.string().regex(/^[0-9a-f]{12,64}$/)]),
    ]),
    run: (pid: number, container?: string) => {
      if (!servers) throw new Error('Servers are not available on this host.')
      return servers.stopLeftover(pid, container)
    },
  },
  // The suggestion in Room for agents to use Automatic: dismissed once, it is not offered again on this host.
  'resources.dismissAutomaticTip': {
    args: z.tuple([]),
    run: () => {
      resources?.dismissAutomaticTip()
      return true
    },
  },
  'resources.host': { args: z.tuple([]), run: () => resources?.host() ?? { memory: null, low: null } },
  'storage.snapshot': {
    args: z.tuple([]),
    run: () => {
      if (!storage) throw new Error('Storage is not available on this host.')
      return storage.snapshot()
    },
  },
  'storage.measure': {
    args: z.tuple([]),
    run: async () => {
      if (!storage) throw new Error('Storage is not available on this host.')
      await storage.measure()
      return storage.snapshot()
    },
  },
  'storage.free': {
    args: z.tuple([z.array(z.string().min(1).max(4096)).max(2000), z.array(z.string().min(1).max(4096)).max(2000)]),
    run: (ids: string[], confirmed: string[]) => {
      if (!storage) throw new Error('Storage is not available on this host.')
      return storage.free(ids, confirmed)
    },
  },
  'background.keepAwake': { args: z.tuple([]), run: () => awake.status() },
  'activity.status': {
    args: z.tuple([]),
    run: () => {
      const items: BackgroundActivity[] = activity.status()
      const phase = updates.status().phase
      if (phase === 'checking' || phase === 'downloading')
        items.push({
          id: 'app-update',
          label: phase === 'checking' ? 'Checking app updates' : 'Downloading app update',
          cancellable: true,
        })
      if (memory?.snapshot().dreaming) items.push({ id: 'memory', label: 'Maintaining memories', cancellable: true })
      if (learning?.snapshot().running) items.push({ id: 'learning', label: 'Learning skills', cancellable: true })
      return items
    },
  },
  'activity.cancel': {
    args: z.tuple([id]),
    run: async (activityId: string) => {
      // Cancel only work whose owner supports it; never kill a service or an arbitrary Git/package operation.
      if (activityId === 'app-update') await updates.cancel()
      else if (activityId === 'memory') memory?.cancel()
      else if (activityId === 'learning') learning?.cancel()
      else activity.cancel(activityId)
    },
  },
  'updates.status': {
    args: z.tuple([]),
    run: () => ({ ...updates.status(), remoteUpdate: hostUpdates.remoteUpdate() }),
  },
  'updates.check': { args: z.tuple([]), run: () => updates.check() },
  'updates.v1Copy': { args: z.tuple([]), run: () => hasV1Copy(host.userData) },
  'updates.removeV1Copy': { args: z.tuple([]), run: () => removeV1Copy(host.userData) },
  'updates.download': { args: z.tuple([]), run: () => updates.download() },
  'updates.skipWait': { args: z.tuple([]), run: () => updates.skipWait() },
  'updates.apply': {
    args: z.tuple([z.boolean().optional()]),
    run: async (now?: boolean) => {
      // `now` installs a release still inside its waiting period, at the person's choice.
      if (now) await updates.skipWait()
      const { result, restartService } = await hostUpdates.apply()
      // The asking device gets the answer first; the service manager then starts the new build.
      if (restartService) setTimeout(() => host.restartService?.(), 1000)
      return result
    },
  },
  'notices.list': { args: z.tuple([]), run: () => notices?.list() ?? [] },
  'notices.dismiss': {
    args: z.tuple([z.string().max(300)]),
    run: (id: string) => {
      // Dismissing what Fix it could have dealt with teaches Ramu not to start that kind by itself.
      noticeFixes?.declined(id)
      return notices?.dismiss(id)
    },
  },
  'notices.clear': { args: z.tuple([]), run: () => notices?.clear() },
  'notices.fix': {
    args: z.tuple([z.string().min(1).max(500)]),
    run: (id: string) => {
      if (!noticeFixes) throw new Error('Fix it is not available on this host.')
      return noticeFixes.fix(id)
    },
  },
})
