import { expect, it } from 'vitest'
import { AppDialogs } from '../src/main/appDialogs'

/** A message box that answers its cancel button when its signal aborts, as Electron's does. */
const box = (options: { cancelId: number; signal?: AbortSignal }) =>
  new Promise<{ response: number }>((resolve) =>
    options.signal?.addEventListener('abort', () => resolve({ response: options.cancelId })),
  )

it('answers an open question with its cancel button when the app quits', async () => {
  const dialogs = new AppDialogs()
  const answer = dialogs.show(box, { cancelId: 1 }, { response: 1 })
  dialogs.closeAll()
  await expect(answer).resolves.toEqual({ response: 1 })
})

it('does not open a question once the app is quitting', async () => {
  const dialogs = new AppDialogs()
  dialogs.closeAll()
  let opened = false
  const answer = await dialogs.show(
    async (_options: { cancelId: number; signal?: AbortSignal }) => {
      opened = true
      return { response: 0 }
    },
    { cancelId: 1 },
    { response: 1 },
  )
  expect(opened).toBe(false)
  expect(answer).toEqual({ response: 1 })
})

it('leaves answered questions alone', async () => {
  const dialogs = new AppDialogs()
  await expect(
    dialogs.show(
      async (_options: { cancelId: number; signal?: AbortSignal }) => ({ response: 0 }),
      { cancelId: 1 },
      { response: 1 },
    ),
  ).resolves.toEqual({
    response: 0,
  })
  dialogs.closeAll()
})
