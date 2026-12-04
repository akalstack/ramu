import { execFileSync } from 'node:child_process'
import { win32 } from 'node:path'
import { expect, it } from 'vitest'
import { installedLauncher, loginCommand, setWindowsLogin, windowsLogin, type Reg } from '../src/main/windowsLogin'

/** `reg` over a registry held in memory, which fails as the real one does when there is no such value. */
function registry() {
  const values = new Map<string, string>()
  const reg: Reg = ([action, key, , name, ...rest]) => {
    const at = `${key!.split('\\').slice(-2).join('\\')}:${name}`
    if (action === 'add') values.set(at, rest[rest.indexOf('/d') + 1]!)
    else if (!values.has(at))
      throw new Error('ERROR: The system was unable to find the specified registry key or value.')
    else if (action === 'delete') values.delete(at)
    const value = values.get(at) ?? ''
    return `\r\n${key}\r\n    ${name}    ${/^0\d0{4}/.test(value) ? 'REG_BINARY' : 'REG_SZ'}    ${value}\r\n`
  }
  return { values, reg }
}
const RUN = 'CurrentVersion\\Run:ramu'
const APPROVED = 'StartupApproved\\Run:ramu'

it('starts the launcher that updates keep, or this copy when it was not installed', () => {
  const exe = 'C:\\Users\\A B\\AppData\\Local\\ramu\\app-1.2.0\\Ramu.exe'
  const launcher = 'C:\\Users\\A B\\AppData\\Local\\ramu\\Ramu.exe'
  expect(loginCommand(exe, (path) => path === launcher)).toBe(`"${launcher}" --start-service`)
  expect(loginCommand(exe, () => false)).toBe(`"${exe}" --start-service`)
  // The service opens the app through the same launcher, since an update deletes the folder this copy runs from.
  expect(installedLauncher(exe, (path) => path === launcher)).toBe(launcher)
  expect(installedLauncher(exe, () => false)).toBe(exe)
})

it('adds and removes the startup entry, and removing one that is not there is fine', () => {
  const { values, reg } = registry()
  expect(windowsLogin('ramu', reg)).toBe('off')
  setWindowsLogin('ramu', '"C:\\Ramu.exe" --start-service', reg)
  expect(values.get(RUN)).toBe('"C:\\Ramu.exe" --start-service')
  expect(windowsLogin('ramu', reg)).toBe('on')
  setWindowsLogin('ramu', null, reg)
  setWindowsLogin('ramu', null, reg)
  expect([...values]).toEqual([])
})

it('knows an entry turned off under Startup apps, and turning it on in Ramu undoes that', () => {
  const { values, reg } = registry()
  setWindowsLogin('ramu', 'run', reg)
  values.set(APPROVED, '020000000000000000000000')
  expect(windowsLogin('ramu', reg)).toBe('on')
  values.set(APPROVED, '0300000012345678ABCDEF01')
  expect(windowsLogin('ramu', reg)).toBe('blocked')
  setWindowsLogin('ramu', 'run', reg)
  expect(windowsLogin('ramu', reg)).toBe('on')
})

// The same calls against Windows itself, under a name of their own that is taken away again.
it.runIf(process.platform === 'win32')('keeps the command exactly as Windows will run it', () => {
  const name = `app.ramu.test.${process.pid}`
  const command = loginCommand('C:\\Program Files\\Ramu Test\\app-1.0.0\\Ramu.exe', () => true)
  try {
    expect(windowsLogin(name)).toBe('off')
    setWindowsLogin(name, command)
    expect(windowsLogin(name)).toBe('on')
    const run = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    const reg = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
    expect(execFileSync(reg, ['query', run, '/v', name], { encoding: 'utf8' })).toContain(command)
  } finally {
    setWindowsLogin(name, null)
  }
  expect(windowsLogin(name)).toBe('off')
})
