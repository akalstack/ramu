import { expect, it } from 'vitest'
import { join } from 'node:path'
import { defaultUserData } from '../src/config'
import { desktopEnvironment } from '../src/openDesktop'

const service = { RAMU_SOCKET: '/tmp/s', RAMU_SUPERVISOR: '1', XPC_SERVICE_NAME: 'app.ramu.server', HOME: '/Users/me' }

it('opens the app on its usual data without telling it so, since a separate profile never updates itself', () => {
  const userData = defaultUserData(process.platform, service)
  expect(desktopEnvironment({ ...service, RAMU_USER_DATA: userData })).toEqual({ HOME: '/Users/me' })
})
it('keeps a separate data folder', () => {
  const userData = join('/tmp', 'ramu-other')
  expect(desktopEnvironment({ ...service, RAMU_USER_DATA: userData })).toMatchObject({ RAMU_USER_DATA: userData })
})
