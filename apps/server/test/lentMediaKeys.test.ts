// A Google key a signed-in provider already holds makes Gemini's media work without pasting it again.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { lentMediaKey, opencodeGoogleKey } from '../src/media/lentKeys'
import { configureProviderApiKeys, configureProviderEnvironment } from '../src/providers/providerBinaries'

const dirs: string[] = []
const dataWith = (auth: unknown) => {
  const data = mkdtempSync(join(tmpdir(), 'ramu-opencode-'))
  dirs.push(data)
  mkdirSync(join(data, 'opencode'))
  writeFileSync(join(data, 'opencode', 'auth.json'), JSON.stringify(auth))
  return data
}

afterEach(() => {
  configureProviderEnvironment({})
  configureProviderApiKeys({})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("reads the Google key OpenCode's /connect saved, and nothing else", () => {
  const data = dataWith({ google: { type: 'api', key: ' AIza-open ' }, openai: { type: 'api', key: 'sk-x' } })
  expect(opencodeGoogleKey({ XDG_DATA_HOME: data })).toBe('AIza-open')
  expect(opencodeGoogleKey({ XDG_DATA_HOME: dataWith({ google: { type: 'oauth', access: 'x' } }) })).toBeNull()
  expect(opencodeGoogleKey({ XDG_DATA_HOME: dataWith({ openai: { type: 'api', key: 'sk-x' } }) })).toBeNull()
  expect(opencodeGoogleKey({ XDG_DATA_HOME: join(tmpdir(), 'ramu-missing-opencode') })).toBeNull()
})

it("lends Gemini OpenCode's Google key, preferring Antigravity's, and never to ElevenLabs", () => {
  expect(lentMediaKey('gemini', () => 'AIza-open')).toEqual({ token: 'AIza-open', from: 'OpenCode' })
  expect(lentMediaKey('elevenlabs', () => 'AIza-open')).toBeNull()
  expect(lentMediaKey('gemini', () => null)).toBeNull()

  configureProviderApiKeys({ opencode: { work: { variable: 'GEMINI_API_KEY', value: 'AIza-login' } } })
  expect(lentMediaKey('gemini', () => 'AIza-open')).toEqual({ token: 'AIza-login', from: 'OpenCode' })

  configureProviderEnvironment({ antigravity: [{ key: 'GEMINI_API_KEY', value: 'AIza-agy' }] })
  expect(lentMediaKey('gemini', () => 'AIza-open')).toEqual({ token: 'AIza-agy', from: 'Antigravity' })
})
