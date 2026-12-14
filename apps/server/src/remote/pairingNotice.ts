// Gets a nearby device's pairing request in front of the person at the host, wherever they are: the open desktop app
// shows it (in the window, or as a system notification), a closed desktop app is opened just to notify, and a headless
// service prints it with the command that answers it.
import { spawn } from 'node:child_process'
import type { PairingRequestView } from './pairingRequests'
import { userEnvironment } from '../userEnvironment'

export interface PairingNoticeOptions {
  /** Pushes the current requests to the desktop apps on this host's local socket. */
  push: (requests: PairingRequestView[]) => void
  /** Whether a desktop app is connected over the local socket now. */
  desktopConnected: () => boolean
  /** The installed desktop app, when this service shipped inside it. */
  desktopApp?: string
  log?: (line: string) => void
  open?: (executable: string) => void
}

/** Opens this host's installed desktop app with `args`, apart from the service, which does not wait for it. */
export function openDesktopApp(executable: string, args: string[]) {
  const child = spawn(executable, args, { detached: true, stdio: 'ignore', env: userEnvironment() })
  child.on('error', () => {})
  child.unref()
}

const openDesktop = (executable: string) => openDesktopApp(executable, ['--pairing-request'])

export function createPairingNotice(options: PairingNoticeOptions) {
  const announced = new Set<string>()
  return (requests: PairingRequestView[]) => {
    options.push(requests)
    const fresh = requests.filter((request) => !announced.has(request.id))
    for (const id of announced) if (!requests.some((request) => request.id === id)) announced.delete(id)
    if (!fresh.length) return
    for (const request of fresh) {
      announced.add(request.id)
      const digits = request.code.replace(/\s/g, '')
      const who = `${request.name || 'a device'} (${request.viaAccount ? 'through your Ramu account' : request.address})`
      ;(options.log ?? console.log)(
        `${request.kind === 'host' ? 'Request to link agents from' : 'Pairing request from'} ${who}, code ${request.code}. ` +
          `If it shows the same code, allow it with \`ramu pair --approve ${digits}\` or decline with \`ramu pair --deny ${digits}\`.`,
      )
    }
    if (!options.desktopConnected() && options.desktopApp) (options.open ?? openDesktop)(options.desktopApp)
  }
}
