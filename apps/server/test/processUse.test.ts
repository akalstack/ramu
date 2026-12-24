import { spawn } from 'node:child_process'
import { expect, it } from 'vitest'
import { parsePs, parseRusage, parseStat, parseWindows, processReader } from '../src/background/processUse'

it('reads macOS’ process list', () => {
  expect(
    parsePs('  7 1 2048 3:07.50 /Applications/My App.app/Contents/MacOS/My App\n 8 7 1 1-02:03:07 -zsh\nbad\n'),
  ).toEqual([
    { pid: 7, ppid: 1, name: 'My App', rssBytes: 2048 * 1024, cpuMs: 187_500, endedMs: 0 },
    { pid: 8, ppid: 7, name: 'zsh', rssBytes: 1024, cpuMs: 93_787_000, endedMs: 0 },
  ])
})

it('reads macOS’ usage records', () => {
  const data = Buffer.alloc(1024)
  const set = (index: number, value: number) => data.writeBigUInt64LE(BigInt(value), 16 + index * 8)
  for (const [index, value] of [
    [0, 24_000],
    [1, 48_000],
    [10, 24_000_000],
    [11, 0],
    [16, 5000],
    [17, 7000],
  ] as const)
    set(index, value)
  expect(parseRusage(`12 ${data.toString('base64')}\n13 short\n`, 24_000_000)).toEqual(
    new Map([[12, { cpuMs: 3, endedMs: 1000, diskBytes: 12_000 }]]),
  )
})

it('reads Linux’ process records, whatever a name holds', () => {
  const fields = ['S', 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 150, 50, 1000, 200, 20, 0, 1, 0, 99, 123, 256]
  expect(parseStat(`42 (a) b (c) ${fields.join(' ')} 0 0`)).toEqual({
    ...{ pid: 42, ppid: 4, name: 'a) b (c', cpuMs: 2000, endedMs: 12_000, rssBytes: 1024 ** 2 },
  })
  expect(parseStat('')).toBeNull()
})

it('reads Windows’ process list', () => {
  const row = {
    ...{ ProcessId: 5, ParentProcessId: 4, Name: 'cl.exe', WorkingSetSize: 4096, KernelModeTime: 10_000 },
    ...{ UserModeTime: 20_000, ReadTransferCount: 10, WriteTransferCount: 5, CommandLine: 'cl.exe /c a.c' },
  }
  const read = {
    pid: 5,
    ppid: 4,
    name: 'cl',
    rssBytes: 4096,
    cpuMs: 3,
    endedMs: 0,
    diskBytes: 15,
    line: 'cl.exe /c a.c',
  }
  expect(parseWindows(`\uFEFF${JSON.stringify([row, { ProcessId: null }])}`)).toEqual([read])
  expect(parseWindows(JSON.stringify(row))).toEqual([read])
})

it('reads the use of a real process on this system', { timeout: 40_000 }, async () => {
  const reader = processReader()
  const child = spawn(process.execPath, [
    '-e',
    'const e=Date.now()+600;while(Date.now()<e);setTimeout(()=>{},30000)',
    'ramu-mark',
  ])
  try {
    await new Promise((done) => setTimeout(done, 1500))
    const rows = (await reader.all()).filter((row) => row.pid === child.pid)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ ppid: process.pid })
    const [use] = await reader.detail(rows)
    expect(use!.cpuMs).toBeGreaterThan(300)
    expect(use!.rssBytes).toBeGreaterThan(5 * 1024 ** 2)
    expect(use!.diskBytes).toBeTypeOf('number')
    expect((await reader.lines(rows)).get(child.pid!)).toContain('ramu-mark')
  } finally {
    child.kill()
  }
})
