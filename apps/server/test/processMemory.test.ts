import { expect, it } from 'vitest'
import { readMemoryProcesses } from '../src/background/resources'

const host = (top: string | Error) =>
  (async (file: string) => {
    if (file === '/bin/ps') return { stdout: ' 10 1 2048 3.0\n 11 10 1024 0.0\n', stderr: '' }
    if (top instanceof Error) throw top
    return { stdout: top, stderr: '' }
  }) as never

it('shows the footprint macOS holds for a process rather than only what is resident', async () => {
  const rows = await readMemoryProcesses('darwin', host('PID MEM\n10 300M\n'))
  // A process top did not list keeps its resident size.
  expect(rows.map((row) => row.rssBytes)).toEqual([300 * 1024 ** 2, 1024 * 1024])
  expect(rows[0]).toMatchObject({ pid: 10, ppid: 1, cpu: 3 })
})

it('keeps resident sizes where top cannot run, and on other systems', async () => {
  const failed = await readMemoryProcesses('darwin', host(new Error('no top')))
  const linux = await readMemoryProcesses('linux', host('PID MEM\n10 300M\n'))
  for (const rows of [failed, linux]) expect(rows.map((row) => row.rssBytes)).toEqual([2048 * 1024, 1024 * 1024])
})
