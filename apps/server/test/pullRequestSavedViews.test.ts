import { expect, it } from 'vitest'
import { registerForgeHandlers } from '../src/ipc/handlers/forge'

const view = { repo: 'p/web', search: '', sort: 'oldest', grouping: 'needs', hideDrafts: true }

it('keeps views saved on the old Needs you tab, whether stored before or sent by an older app, as All open', () => {
  let kept: unknown = [{ ...view, id: 'a', name: 'Stored', filter: 'needs-you' }]
  const methods = registerForgeHandlers({
    workspace: { getAppState: () => kept, setAppState: (_key: string, value: unknown) => (kept = value) },
  } as never)
  const stored = { ...view, id: 'a', name: 'Stored', filter: 'open' }
  expect(methods['forge.pullRequestViews']!.run()).toEqual([stored])

  const save = methods['forge.savePullRequestView']!
  const saved = save.run(...(save.args.parse([{ ...view, id: 'b', name: 'Sent', filter: 'needs-you' }]) as [never]))
  expect(saved).toEqual([stored, { ...view, id: 'b', name: 'Sent', filter: 'open' }])
  expect(kept).toEqual(saved)
})
