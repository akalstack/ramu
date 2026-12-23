import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** What one process has used since it started. */
export interface ProcessUse {
  pid: number
  ppid: number
  /** Its program's file name, without `.exe`. */
  name: string
  rssBytes: number
  /** Its own processor time. */
  cpuMs: number
  /** Processor time of the children it started that have ended, or 0 where the system does not say. */
  endedMs: number
  /** Bytes read from and written to disk; left out where they cannot be read. */
  diskBytes?: number
  /** Its full command line, where it comes with the reading. It is compared with the agent's calls and never kept. */
  line?: string
}

export interface ProcessReader {
  /** Every process on the host, cheaply. */
  all(): Promise<ProcessUse[]>
  /** What `all` leaves out of these processes: disk use and the time of ended children. */
  detail(rows: readonly ProcessUse[]): Promise<ProcessUse[]>
  /** The command lines of these processes. */
  lines(rows: readonly ProcessUse[]): Promise<Map<number, string>>
}

const baseName = (path: string) => (path.split(/[\\/]/).at(-1) ?? path).replace(/\.exe$/i, '').replace(/^-/, '')

/** `ps`'s time column: `3:07.42`, or `1-02:03:07`. */
function clockMs(text: string): number {
  const [clock, days] = text.split('-').reverse()
  const seconds = clock!.split(':').reduce((sum, part) => sum * 60 + Number(part.replace(',', '.')), 0)
  return (seconds + Number(days ?? 0) * 86_400) * 1000
}

export function parsePs(text: string): ProcessUse[] {
  return text.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d:.,-]+)\s+(.+)$/.exec(line)
    if (!match) return []
    const cpuMs = clockMs(match[4]!)
    if (!Number.isFinite(cpuMs)) return []
    return [
      {
        pid: Number(match[1]),
        ppid: Number(match[2]),
        rssBytes: Number(match[3]) * 1024,
        cpuMs,
        endedMs: 0,
        name: baseName(match[5]!.trim()),
      },
    ]
  })
}

/**
 * macOS tells a process's disk use and its ended children's time only through `proc_pid_rusage`, which its own script
 * runner can call. It answers for the person's own processes without any right to be granted.
 */
const RUSAGE_SCRIPT = `ObjC.import('Foundation')
ObjC.bindFunction('proc_pid_rusage', ['int', ['int', 'int', 'void *']])
function run(pids) {
  const lines = []
  for (const pid of pids) {
    const data = $.NSMutableData.dataWithLength(1024)
    if ($.proc_pid_rusage(Number(pid), 4, data.mutableBytes) === 0) lines.push(pid + ' ' + data.base64EncodedStringWithOptions(0).js)
  }
  return lines.join('\\n')
}`

/** `rusage_info_v4`: a 16-byte id, then 64-bit counters, of which times are in the processor's own ticks. */
export function parseRusage(text: string, ticksPerSecond: number): Map<number, Partial<ProcessUse>> {
  const found = new Map<number, Partial<ProcessUse>>()
  for (const line of text.split('\n')) {
    const [pid, encoded] = line.trim().split(' ')
    const data = Buffer.from(encoded ?? '', 'base64')
    if (!pid || data.length < 16 + 18 * 8) continue
    const counter = (index: number) => Number(data.readBigUInt64LE(16 + index * 8))
    const ms = (ticks: number) => (ticks * 1000) / ticksPerSecond
    found.set(Number(pid), {
      cpuMs: ms(counter(0) + counter(1)),
      endedMs: ms(counter(10) + counter(11)),
      diskBytes: counter(16) + counter(17),
    })
  }
  return found
}

function macReader(): ProcessReader {
  let ticks: Promise<number> | undefined
  return {
    all: async () => {
      const { stdout } = await run('/bin/ps', ['-axo', 'pid=,ppid=,rss=,time=,comm='], {
        timeout: 3000,
        maxBuffer: 8_000_000,
      })
      return parsePs(String(stdout))
    },
    detail: async (rows) => {
      if (!rows.length) return []
      // Apple's processors count in ticks of their own; Intel's count nanoseconds.
      ticks ??=
        process.arch === 'arm64'
          ? run('/usr/sbin/sysctl', ['-n', 'hw.tbfrequency'], { timeout: 2000 })
              .then(({ stdout }) => Number(stdout) || 24_000_000)
              .catch(() => 24_000_000)
          : Promise.resolve(1_000_000_000)
      const perSecond = await ticks
      const { stdout } = await run(
        '/usr/bin/osascript',
        ['-l', 'JavaScript', '-e', RUSAGE_SCRIPT, ...rows.map((row) => String(row.pid))],
        { timeout: 5000, maxBuffer: 8_000_000 },
      ).catch(() => ({ stdout: '' }))
      const found = parseRusage(String(stdout), perSecond)
      return rows.map((row) => ({ ...row, ...found.get(row.pid) }))
    },
    lines: (rows) => psLines(rows.map((row) => row.pid)),
  }
}

async function psLines(pids: readonly number[]): Promise<Map<number, string>> {
  if (!pids.length) return new Map()
  const { stdout } = await run('/bin/ps', ['-ww', '-o', 'pid=,args=', '-p', pids.join(',')], {
    timeout: 3000,
    maxBuffer: 32_000_000,
  })
  const wanted = new Set(pids)
  const lines = new Map<number, string>()
  let last: number | null = null
  for (const line of String(stdout).split('\n')) {
    const match = /^\s*(\d+)\s(.*)$/.exec(line)
    const pid = match ? Number(match[1]) : null
    if (pid !== null && wanted.has(pid) && !lines.has(pid)) lines.set((last = pid), match![2]!)
    // A command of several lines may be printed as such.
    else if (last !== null) lines.set(last, `${lines.get(last)}\n${line}`)
  }
  return lines
}

/** `/proc/<pid>/stat`: the name stands in brackets and may hold anything, so the fields are counted from its end. */
export function parseStat(text: string): Omit<ProcessUse, 'diskBytes' | 'line'> | null {
  const open = text.indexOf('(')
  const close = text.lastIndexOf(')')
  if (open < 0 || close < 0) return null
  const fields = text.slice(close + 2).split(' ')
  const ticks = (index: number) => Number(fields[index])
  // Linux tells times to programs in hundredths of a second, and memory in pages of 4 KB on nearly every host.
  const row = {
    pid: Number(text.slice(0, open)),
    ppid: ticks(1),
    name: text.slice(open + 1, close),
    cpuMs: (ticks(11) + ticks(12)) * 10,
    endedMs: (ticks(13) + ticks(14)) * 10,
    rssBytes: ticks(21) * 4096,
  }
  return Object.values(row).some((value) => Number.isNaN(value)) ? null : row
}

const linuxReader: ProcessReader = {
  all: async () => {
    const pids = (await readdir('/proc')).filter((name) => /^\d+$/.test(name))
    const rows = await Promise.all(
      pids.map(async (pid) => parseStat(await readFile(`/proc/${pid}/stat`, 'utf8').catch(() => ''))),
    )
    return rows.filter((row) => row !== null)
  },
  detail: (rows) =>
    Promise.all(
      rows.map(async (row) => {
        // Only the person's own processes can be read.
        const text = await readFile(`/proc/${row.pid}/io`, 'utf8').catch(() => '')
        const bytes = (key: string) => Number(new RegExp(`^${key}: (\\d+)$`, 'm').exec(text)?.[1])
        const diskBytes = bytes('read_bytes') + bytes('write_bytes')
        return Number.isFinite(diskBytes) ? { ...row, diskBytes } : row
      }),
    ),
  lines: async (rows) =>
    new Map(
      await Promise.all(
        rows.map(async ({ pid }): Promise<[number, string]> => [
          pid,
          (await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).replace(/\0/g, ' '),
        ]),
      ),
    ),
}

const WINDOWS_SCRIPT = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, KernelModeTime, UserModeTime, ReadTransferCount, WriteTransferCount, CommandLine | ConvertTo-Json -Compress`

/** Windows' process list has everything in one reading; its times count tenths of a microsecond. */
export function parseWindows(text: string): ProcessUse[] {
  const parsed = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown> | Record<string, unknown>[]
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((row) => {
    const number = (key: string) => Number(row[key] ?? 0)
    if (!Number.isInteger(row.ProcessId)) return []
    return [
      {
        pid: number('ProcessId'),
        ppid: number('ParentProcessId'),
        name: baseName(String(row.Name ?? '')),
        rssBytes: number('WorkingSetSize'),
        cpuMs: (number('KernelModeTime') + number('UserModeTime')) / 10_000,
        endedMs: 0,
        diskBytes: number('ReadTransferCount') + number('WriteTransferCount'),
        ...(typeof row.CommandLine === 'string' ? { line: row.CommandLine } : {}),
      },
    ]
  })
}

const windowsReader: ProcessReader = {
  all: async () => {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SCRIPT], {
      timeout: 15_000,
      maxBuffer: 32_000_000,
      windowsHide: true,
    })
    return parseWindows(String(stdout))
  },
  detail: (rows) => Promise.resolve([...rows]),
  lines: (rows) => Promise.resolve(new Map(rows.map((row) => [row.pid, row.line ?? '']))),
}

export const processReader = (platform = process.platform): ProcessReader =>
  platform === 'win32' ? windowsReader : platform === 'linux' ? linuxReader : macReader()
