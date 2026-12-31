import { useEffect, useMemo, useState } from 'react'
import { cookiesAfter, fitsProfile } from '@ramu/shared/browserImport'
import { BROWSER_DATA_BLOCKED, IMPORT_AGAIN, MAX_IMPORT_WEBSITES, PROFILE_COOKIES } from '@ramu/shared/types/browser'
import { MacPermission } from './MacPermission'
import type {
  BrowserImportCheck,
  BrowserImportDomain,
  BrowserImportProfile,
  BrowserImportSource,
  BrowserImportStaged,
  BrowserProfileInfo,
} from '@ramu/shared/types/browser'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { SearchField } from '@/components/search-field'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/dialog'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { VirtualList } from '../lib/VirtualList'
import { Dropdown } from '../Menu'
import { importApi, type BrowserImportScope } from './browserImportApi'
import {
  IMPORT_CAVEAT,
  canImport,
  defaultImportName,
  importTargets,
  resultLines,
  selectedCookieCount,
  toggleDomain,
  matchingDomains,
  toggleAll,
} from './browserImportModel'

/** The choice in Import into that makes a profile of its own; no saved profile has this id. */
const NEW = ''

type Step = 'profile' | 'reading' | 'sites' | 'checking' | 'review' | 'importing' | 'result'

/**
 * Copies sign-ins once from another browser into the profile new tabs use, another saved one, or a new one. Every step
 * names what it does and reads nothing more: profile names first, then site names with counts (the macOS keychain asks
 * here for Chrome and Edge), then the copy. A new profile stays hidden from agents until the person keeps it; a saved
 * one keeps its own cookies for every website the person does not tick to replace.
 */
export function BrowserImportWizard({
  hostId,
  scope = 'desktop',
  source,
  existing,
  newTabs,
  onClose,
  onChanged,
  onKept,
}: {
  hostId: string
  scope?: BrowserImportScope
  source: BrowserImportSource
  existing: readonly BrowserProfileInfo[]
  /** The profile new tabs use now, chosen at first. */
  newTabs: string
  onClose(): void
  onChanged(): void
  /** The person kept the new profile, or sign-ins were copied into a saved one. */
  onKept?(profile: { id: string; name: string }): void
}) {
  useLanguage()
  const [step, setStep] = useState<Step>('profile')
  const [profiles, setProfiles] = useState<BrowserImportProfile[] | null>(null)
  const [token, setToken] = useState('')
  const [domains, setDomains] = useState<BrowserImportDomain[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Long cookie lists are searched by address; Select all acts on what the search shows.
  const [search, setSearch] = useState('')
  const shown = useMemo(() => matchingDomains(domains, search), [domains, search])
  const [name, setName] = useState('')
  const targets = importTargets(existing)
  const [into, setInto] = useState(() => (targets.some((profile) => profile.id === newTabs) ? newTabs : NEW))
  const target = targets.find((profile) => profile.id === into)
  const targetName = target ? (target.builtin ? t(target.name) : target.name) : name.trim()
  // What a saved profile holds of the chosen websites, and which of those the person ticked to replace.
  const [check, setCheck] = useState<BrowserImportCheck | null>(null)
  const [replace, setReplace] = useState<Set<string>>(new Set())
  const [staged, setStaged] = useState<BrowserImportStaged | null>(null)
  const [error, setError] = useState('')
  const api = useMemo(() => importApi(scope, hostId), [scope, hostId])

  // The system refused to let Ramu read the browser: offer the setting that allows it, then look again.
  const [blocked, setBlocked] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setBlocked(false)
    setProfiles(null)
    api.profiles(source.id).then(
      (list) => active && setProfiles(list),
      (reason) => {
        if (!active) return
        if (errorText(reason) === BROWSER_DATA_BLOCKED) setBlocked(true)
        else setError(t(errorText(reason)))
      },
    )
    return () => {
      active = false
    }
  }, [api, source.id, attempt])

  // Closing at any point gives up what was read, and removes a copy that was not kept.
  const finish = async (discardStaged: boolean) => {
    try {
      // A saved profile that took nothing leaves what was read waiting too.
      if (token && !staged?.result.imported) await api.cancel(token)
      if (discardStaged && staged && !staged.saved) await api.discard(staged.profileId)
    } catch {
      /* Nothing left to give up. */
    }
    onChanged()
    onClose()
  }

  const choose = async (entry: BrowserImportProfile) => {
    setError('')
    setStep('reading')
    try {
      const read = await api.inspect(source.id, entry.id)
      setToken(read.token)
      setDomains(read.domains)
      setName(defaultImportName(source.name, entry.name, existing))
      setSelected(new Set())
      setStep('sites')
    } catch (reason) {
      setError(t(errorText(reason)))
      setStep('profile')
    }
  }

  const review = async () => {
    setError('')
    setCheck(null)
    setReplace(new Set())
    if (!target) return setStep('review')
    setStep('checking')
    try {
      setCheck(await api.check(token, [...selected], target.id))
      setStep('review')
    } catch (reason) {
      setError(t(errorText(reason)))
      setStep(errorText(reason) === IMPORT_AGAIN ? 'profile' : 'sites')
    }
  }

  const run = async () => {
    setStep('importing')
    setError('')
    try {
      setStaged(
        await api.run(token, [...selected], target ? { profileId: target.id, replace: [...replace] } : name.trim()),
      )
      setStep('result')
    } catch (reason) {
      setError(t(errorText(reason)))
      // What was read is gone, so asking again from here could only fail the same way.
      setStep(errorText(reason) === IMPORT_AGAIN ? 'profile' : 'review')
    }
  }

  const keep = async () => {
    if (!staged) return
    try {
      if (!staged.saved) await api.keep(staged.profileId)
      else if (!staged.result.imported) await api.cancel(token)
      onChanged()
      if (staged.result.imported) onKept?.({ id: staged.profileId, name: targetName })
      onClose()
    } catch (reason) {
      setError(t(errorText(reason)))
    }
  }

  // Closing the result of a new profile gives it up; in a saved one the sign-ins are there already.
  const close = (open: boolean) => {
    if (open || step === 'importing') return
    void (staged?.saved ? keep() : finish(step === 'result'))
  }

  const cookies = useMemo(() => selectedCookieCount(domains, selected), [domains, selected])
  // Beside the buttons of the step it belongs to, so it is seen where the person pressed.
  const problem = error && (
    <p role="alert" className="m-0 text-caption text-bad">
      {error}
    </p>
  )

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-h-[calc(100vh-48px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('Import signed-in sessions from {0}', { 0: source.name })}</DialogTitle>
          <DialogDescription>
            {t(
              'Copies sign-in cookies once into a Ramu profile on this computer. Passwords, history and extensions are not copied, and {0} is never changed.',
              { 0: source.name },
            )}
          </DialogDescription>
        </DialogHeader>
        {step === 'profile' && (
          <div className="flex flex-col gap-2">
            <span className="text-caption text-muted-foreground">{t('Choose the browser profile to copy from.')}</span>
            {blocked ? (
              <MacPermission
                pane="full-disk-access"
                reason={t('macOS blocked Ramu from reading {0}’s data.', { 0: source.name })}
                onCheckAgain={() => setAttempt((count) => count + 1)}
              />
            ) : !profiles ? (
              <span className="text-caption">{t('Looking for profiles…')}</span>
            ) : profiles.length ? (
              profiles.map((entry) => (
                <Button key={entry.id} variant="secondary" onClick={() => void choose(entry)}>
                  {entry.name}
                </Button>
              ))
            ) : (
              <span className="text-caption">
                {t('No {0} profiles were found on this computer. Sign in to a Ramu profile instead.', {
                  0: source.name,
                })}
              </span>
            )}
            {problem}
          </div>
        )}
        {step === 'reading' && (
          <span role="status" className="text-caption">
            {t('Reading website names… macOS may ask you to allow keychain access.')}
          </span>
        )}
        {step === 'sites' && (
          <div className="flex flex-col gap-2">
            <span className="text-caption text-muted-foreground">
              {selected.size
                ? t('{0} of {1} websites selected', { 0: selected.size, 1: domains.length })
                : t('Choose the websites to copy. None are selected yet.')}
            </span>
            {domains.length > 0 && (
              <div className="flex items-center gap-2">
                <SearchField className="flex-1" value={search} onChange={setSearch} label={t('Search websites')} />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!shown.length}
                  onClick={() => setSelected((current) => toggleAll(current, shown))}
                >
                  {shown.length && shown.every((entry) => selected.has(entry.domain))
                    ? t('Clear')
                    : search.trim()
                      ? t('Select shown')
                      : t('Select all')}
                </Button>
              </div>
            )}
            {!domains.length ? (
              <span className="text-caption">{t('This profile has no sign-in cookies to copy.')}</span>
            ) : !shown.length ? (
              <span className="text-caption text-muted-foreground">
                {t('No website matches “{0}”.', { 0: search.trim() })}
              </span>
            ) : (
              <VirtualList
                items={shown}
                rowHeight={24}
                itemKey={(entry) => entry.domain}
                resetKey={search}
                overlay
                className="max-h-64"
                renderItem={(entry) => (
                  <label className="flex h-full cursor-default items-center gap-2 text-control">
                    <input
                      type="checkbox"
                      checked={selected.has(entry.domain)}
                      onChange={() => setSelected((current) => toggleDomain(current, entry.domain))}
                    />
                    <span className="min-w-0 flex-1 truncate">{entry.domain}</span>
                    <span className="text-caption text-muted-foreground tabular-nums">{entry.cookies}</span>
                  </label>
                )}
              />
            )}
            <div className="flex items-center gap-2 text-control">
              <span className="flex-none">{t('Import into')}</span>
              <Dropdown
                className="min-w-0 flex-1"
                label={t('Import into')}
                value={into}
                options={[
                  ...targets.map((profile) => ({
                    value: profile.id,
                    label: profile.builtin ? t(profile.name) : profile.name,
                    ...(profile.id === newTabs ? { tag: t('New tabs') } : {}),
                  })),
                  { value: NEW, label: t('New profile') },
                ]}
                onChange={setInto}
              />
            </div>
            {!target && (
              <Input
                aria-label={t('New profile name')}
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
            )}
            {selected.size > MAX_IMPORT_WEBSITES ? (
              <p role="status" className="m-0 text-caption text-bad">
                {t('One import takes up to {0} websites. Choose fewer to go on.', { 0: MAX_IMPORT_WEBSITES })}
              </p>
            ) : (
              !target &&
              cookies > PROFILE_COOKIES && (
                <p role="status" className="m-0 text-caption text-muted-foreground">
                  {t(
                    'These websites have {0} cookies, and one profile keeps about {1}. Choose fewer websites, or some of them may still ask you to sign in.',
                    { 0: cookies, 1: PROFILE_COOKIES },
                  )}
                </p>
              )
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => void finish(false)}>
                {t('Cancel')}
              </Button>
              <Button disabled={!canImport(selected, target ? targetName : name)} onClick={() => void review()}>
                {t('Review')}
              </Button>
            </div>
          </div>
        )}
        {step === 'checking' && (
          <span role="status" className="text-caption">
            {t('Looking at what {0} has…', { 0: targetName })}
          </span>
        )}
        {step === 'review' && (
          <div className="flex flex-col gap-2 text-control">
            <p className="m-0">
              {t(
                target
                  ? 'Copy {0} cookies from {1} websites into {2} on this computer?'
                  : 'Copy {0} cookies from {1} websites into a new profile named {2} on this computer?',
                { 0: cookies, 1: selected.size, 2: targetName },
              )}
            </p>
            <p className="m-0 text-caption text-muted-foreground">
              {t('Agents using this profile can open these websites signed in as you.')}{' '}
              {t('Nothing is shared with other computers.')}
            </p>
            {!!check?.taken.length && (
              <>
                <div className="flex items-center gap-2">
                  <p className="m-0 min-w-0 flex-1">
                    {t(
                      '{0} already has cookies for these websites, which may be a sign-in. They stay unless you tick Replace.',
                      { 0: targetName },
                    )}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setReplace((current) => toggleAll(current, check.taken))}
                  >
                    {check.taken.every((site) => replace.has(site.domain)) ? t('Clear') : t('Replace all')}
                  </Button>
                </div>
                <VirtualList
                  items={check.taken}
                  rowHeight={24}
                  itemKey={(site) => site.domain}
                  overlay
                  className="max-h-48"
                  renderItem={(site) => (
                    <label className="flex h-full cursor-default items-center gap-2 text-control">
                      <span className="min-w-0 flex-1 truncate" title={site.domain}>
                        {site.domain}
                      </span>
                      <span className="flex flex-none items-center gap-1.5 text-caption text-muted-foreground">
                        <input
                          type="checkbox"
                          aria-label={t('Replace {0}', { 0: site.domain })}
                          checked={replace.has(site.domain)}
                          onChange={() => setReplace((current) => toggleDomain(current, site.domain))}
                        />
                        {t('Replace')}
                      </span>
                    </label>
                  )}
                />
              </>
            )}
            {check && !fitsProfile(check, replace) && (
              <p role="alert" className="m-0 text-caption text-bad">
                {t(
                  '{0} has {1} cookies and would have {2}, but one profile keeps about {3}. Go back and choose fewer websites, or a new profile.',
                  { 0: targetName, 1: check.held, 2: cookiesAfter(check, replace), 3: PROFILE_COOKIES },
                )}
              </p>
            )}
            {problem}
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setError('')
                  setStep('sites')
                }}
              >
                {t('Back')}
              </Button>
              <Button
                disabled={!!check && ((!check.adds && !replace.size) || !fitsProfile(check, replace))}
                onClick={() => void run()}
              >
                {t('Import sessions')}
              </Button>
            </div>
          </div>
        )}
        {step === 'importing' && (
          <span role="status" className="text-caption">
            {t('Copying…')}
          </span>
        )}
        {step === 'result' && staged && (
          <div className="flex flex-col gap-2 text-control">
            {resultLines(staged.result).map((line) => (
              <p key={line} className="m-0">
                {line}
              </p>
            ))}
            <p className="m-0 text-caption text-muted-foreground">{t(IMPORT_CAVEAT)}</p>
            {!staged.saved && (
              <p className="m-0 text-caption">{t('The new profile stays hidden from agents until you keep it.')}</p>
            )}
            {problem}
            <div className="flex justify-end gap-2">
              {!staged.saved && (
                <Button variant="ghost" onClick={() => void finish(true)}>
                  {t('Discard')}
                </Button>
              )}
              <Button onClick={() => void keep()}>{staged.saved ? t('Done') : t('Keep profile')}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
