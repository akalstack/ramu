import { expect, it } from 'vitest'
import { keepAwakeCommand } from '../src/background/keepAwake'
import { readHostMemory, readProcesses, WINDOWS_PROCESS_SCRIPT } from '../src/background/resources'
import { defaultSearchDirs } from '../src/providers/adapter'
import { executableFiles, windowsToolDirs } from '../src/providers/providerBinaries'
import { launcherTarget, runnable } from '../src/providers/windowsCommand'

const NPM = 'C:\\Users\\me\\AppData\\Roaming\\npm'
const SHIM = [
  '@ECHO off',
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ') ELSE (',
  '  SET "_prog=node"',
  ')',
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*',
].join('\r\n')

it('looks for a command under the extensions Windows starts, never the shell script npm leaves beside them', () => {
  expect(executableFiles(NPM, 'codex', 'win32')).toEqual([
    `${NPM}\\codex.exe`,
    `${NPM}\\codex.cmd`,
    `${NPM}\\codex.bat`,
  ])
  expect(executableFiles(NPM, 'gh.exe', 'win32')).toEqual([`${NPM}\\gh.exe`])
  expect(executableFiles('', 'C:\\tools\\claude', 'win32')).toContain('C:\\tools\\claude.exe')
  expect(executableFiles('/usr/local/bin', 'codex', 'linux')).toEqual(['/usr/local/bin/codex'])
})

it('searches the folders Windows installers use for provider CLIs, gh and ripgrep', () => {
  const dirs = windowsToolDirs(
    {
      APPDATA: 'C:\\Users\\me\\AppData\\Roaming',
      LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
      ProgramFiles: 'D:\\Apps',
    },
    'C:\\Users\\me',
  )
  expect(dirs).toEqual(
    expect.arrayContaining([
      'C:\\Users\\me\\.local\\bin',
      NPM,
      'C:\\Users\\me\\AppData\\Local\\pnpm',
      'C:\\Users\\me\\scoop\\shims',
      'C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links',
      'D:\\Apps\\GitHub CLI',
      'D:\\Apps\\nodejs',
    ]),
  )
  expect(defaultSearchDirs('/home/me', 'win32')).not.toContain('/opt/homebrew/bin')
  expect(defaultSearchDirs('/home/me', 'darwin')).toContain('/opt/homebrew/bin')
})

it('starts the script an npm launcher names with Node, so no argument goes through a shell', () => {
  const read = () => SHIM
  const script = `${NPM}\\node_modules\\@openai\\codex\\bin\\codex.js`
  expect(launcherTarget(`${NPM}\\codex.cmd`, read)).toBe(script)
  expect(launcherTarget(`${NPM}\\codex.exe`, read)).toBeNull()
  const env = { PATH: '' }
  // A Node beside the launcher wins, as it does in the launcher itself.
  expect(runnable(`${NPM}\\codex.cmd`, ['app-server', '--stdio'], 'win32', { read, exists: () => true, env })).toEqual({
    file: `${NPM}\\node.exe`,
    args: [script, 'app-server', '--stdio'],
  })
  // Without any Node the launcher is left as it is, and starting it reports the failure.
  expect(runnable(`${NPM}\\codex.cmd`, ['x'], 'win32', { read, exists: () => false, env }).file).toBe(
    `${NPM}\\codex.cmd`,
  )
  // pnpm writes the folder as %~dp0, and a launcher may name a program instead of a script.
  const pnpm = () => '@"%~dp0\\..\\tool\\bin\\tool.exe" %*'
  expect(runnable('C:\\pnpm\\tool.cmd', ['a b'], 'win32', { read: pnpm })).toEqual({
    file: 'C:\\tool\\bin\\tool.exe',
    args: ['a b'],
  })
  expect(runnable('/usr/local/bin/codex', ['x'], 'darwin')).toEqual({ file: '/usr/local/bin/codex', args: ['x'] })
})

it('holds Windows awake with PowerShell for this service’s lifetime, only on AC power when asked', () => {
  const always = keepAwakeCommand('win32', 'always', 4242, { SystemRoot: 'C:\\Windows' })!
  expect(always.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  const script = always.args.at(-1)!
  expect(script).toContain('Get-Process -Id 4242')
  expect(script).toContain('SetThreadExecutionState')
  expect(script).not.toContain('PowerLineStatus')
  expect(keepAwakeCommand('win32', 'plugged-in', 1, {})!.args.at(-1)).toContain('PowerLineStatus')
  expect(keepAwakeCommand('darwin', 'plugged-in', 7)).toEqual({ file: '/usr/bin/caffeinate', args: ['-s', '-w', '7'] })
  expect(keepAwakeCommand('linux', 'always', 7)).toBeNull()
})

it('reads memory and the process table on Windows in the shape the other systems give', async () => {
  const memory = await readHostMemory('win32')
  expect(memory!.totalBytes).toBeGreaterThan(0)
  expect(memory!.availableBytes).toBeLessThanOrEqual(memory!.totalBytes)
  const calls: string[][] = []
  const rows = await readProcesses('win32', (async (file: string, args: string[]) => {
    calls.push([file, ...args])
    return { stdout: '4 0 148 0\r\n9120 4 20480 0\r\n', stderr: '' }
  }) as never)
  expect(calls[0]).toEqual(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROCESS_SCRIPT])
  expect(rows).toHaveLength(2)
})
