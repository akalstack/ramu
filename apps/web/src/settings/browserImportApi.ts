import type { BrowserImportTarget } from '@ramu/shared/types/browser'
import { invokeOn, ramu } from '../ipc'

/** Which browser the sign-ins live in: the desktop's own, or the Chromium this host runs. */
export type BrowserImportScope = 'desktop' | 'host'

export function importApi(scope: BrowserImportScope, hostId: string) {
  return scope === 'host'
    ? {
        profiles: (source: string) => invokeOn(hostId, 'hostBrowser.importProfiles', source),
        inspect: (source: string, profile: string) => invokeOn(hostId, 'hostBrowser.importInspect', source, profile),
        check: (token: string, domains: string[], profile: string) =>
          invokeOn(hostId, 'hostBrowser.importCheck', token, domains, profile),
        run: (token: string, domains: string[], target: BrowserImportTarget) =>
          invokeOn(hostId, 'hostBrowser.importRun', token, domains, target),
        cancel: (token: string) => invokeOn(hostId, 'hostBrowser.importCancel', token),
        keep: (profile: string) => invokeOn(hostId, 'hostBrowser.importKeep', profile),
        discard: (profile: string) => invokeOn(hostId, 'hostBrowser.importDiscard', profile),
        websites: (profile: string) => invokeOn(hostId, 'hostBrowser.importWebsites', profile),
        remove: (profile: string) => invokeOn(hostId, 'hostBrowser.importRemove', profile),
      }
    : {
        profiles: (source: string) => ramu.invoke('browser.import.profiles', hostId, source),
        inspect: (source: string, profile: string) => ramu.invoke('browser.import.inspect', hostId, source, profile),
        check: (token: string, domains: string[], profile: string) =>
          ramu.invoke('browser.import.check', hostId, token, domains, profile),
        run: (token: string, domains: string[], target: BrowserImportTarget) =>
          ramu.invoke('browser.import.run', hostId, token, domains, target),
        cancel: (token: string) => ramu.invoke('browser.import.cancel', hostId, token),
        keep: (profile: string) => ramu.invoke('browser.import.keep', hostId, profile),
        discard: (profile: string) => ramu.invoke('browser.import.discard', hostId, profile),
        websites: (profile: string) => ramu.invoke('browser.import.websites', hostId, profile),
        remove: (profile: string) => ramu.invoke('browser.import.remove', hostId, profile),
      }
}
