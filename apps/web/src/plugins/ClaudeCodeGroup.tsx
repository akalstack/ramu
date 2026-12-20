import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from '@/icons'
import {
  claudeCodeCommand,
  claudeCodeArgs,
  claudeCodeLine,
  type ClaudeCodeAction,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import type { PluginReview } from '@ramu/shared/plugins'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionGrid, ExtensionItem, Quiet, SectionTitle } from '../connectors/parts'
import { ClaudeCodeDetail } from './ClaudeCodeDetail'
import { PluginReviewDialog } from './PluginReviewDialog'

/**
 * Browse's Claude Code group: the plugins Claude Code has on this host, the marketplaces it knows and what they offer.
 * Hidden where Claude Code is missing or signed out. Adding or installing runs the `claude plugin` command only after
 * a click, with the exact command shown first.
 */
export function ClaudeCodeGroup({ query }: { query: string }) {
  useLanguage()
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const [state, setState] = useState<ClaudeCodePlugins | null>(null)
  const [pending, setPending] = useState<ClaudeCodeAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [review, setReview] = useState<PluginReview | null>(null)
  const load = useCallback(() => void invoke('claudePlugins.list').then(setState, () => setState(null)), [invoke])
  useEffect(() => {
    load()
    return on('connectors:changed', load)
  }, [load, on])
  if (!state?.available) return null
  const text = query.trim().toLowerCase()
  const matches = (...values: (string | null)[]) => !text || values.some((value) => value?.toLowerCase().includes(text))
  const installed = state.installed.filter((plugin) => matches(plugin.name, plugin.description))
  const offers = state.marketplaces.flatMap((market) =>
    market.plugins
      .filter((plugin) => !plugin.installed && matches(plugin.name, plugin.description, plugin.category))
      .map((plugin) => ({ ...plugin, marketplace: market.name })),
  )
  const openPlugin = state.installed.find((plugin) => plugin.id === openId) ?? null
  const args = pending ? claudeCodeArgs(pending) : null
  const run = () => {
    if (!pending || busy) return
    setBusy(true)
    setError(null)
    void invoke('claudePlugins.run', pending)
      .then(() => {
        setPending(null)
        load()
      })
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const ask = (action: ClaudeCodeAction) => {
    setError(null)
    setPending(action)
  }
  return (
    <>
      <SectionTitle
        title={t('Claude Code')}
        count={state.installed.length}
        help={t('Plugins Claude Code has on this host. Adding one runs the claude command shown, only when you click.')}
      />
      {error && <Quiet alert>{error}</Quiet>}
      {args && pending && (
        <div className="flex items-center gap-2 px-2 py-2 text-caption">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {t('Runs on this host:')} <code>{claudeCodeCommand(args)}</code>
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={run}>
            {busy && <RefreshCw size={13} className="animate-spin" aria-hidden />}
            {t('Run')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending(null)}>
            {t('Cancel')}
          </Button>
        </div>
      )}
      <ExtensionGrid label={t('Claude Code')}>
        {state.addRamu && !text && (
          <ExtensionItem
            name="ramu"
            title={t('Ramu plugins for Claude Code')}
            subtitle={state.addRamu.command}
            action={
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => ask({ kind: 'marketplace-add', source: state.addRamu!.source })}
              >
                {t('Add marketplace')}
              </Button>
            }
          />
        )}
        {installed.map((plugin) => (
          <ExtensionItem
            key={plugin.id}
            name={plugin.name}
            subtitle={claudeCodeLine(plugin, t)}
            muted={plugin.enabled === false}
            selected={plugin.id === openId}
            onOpen={() => setOpenId(plugin.id)}
            badge={
              <span className="flex items-center gap-1.5">
                {plugin.enabled === false && <Badge variant="outline">{t('Off')}</Badge>}
                <span className="text-caption text-muted-foreground">{plugin.marketplace}</span>
              </span>
            }
          />
        ))}
        {offers.map((plugin) => (
          <ExtensionItem
            key={plugin.id}
            name={plugin.name}
            subtitle={plugin.description}
            badge={<span className="text-caption text-muted-foreground">{plugin.marketplace}</span>}
            action={
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-label={t('Install {name}', { name: plugin.name })}
                onClick={() => ask({ kind: 'install', id: plugin.id })}
              >
                {t('Install')}
              </Button>
            }
          />
        ))}
      </ExtensionGrid>
      {installed.length === 0 && offers.length === 0 && !state.addRamu && <Quiet>{t('Nothing matches.')}</Quiet>}
      {openPlugin && !review && (
        <ClaudeCodeDetail plugin={openPlugin} onReview={setReview} onChanged={load} onClose={() => setOpenId(null)} />
      )}
      {review && (
        <PluginReviewDialog
          review={review}
          onDone={() => {
            setReview(null)
            load()
          }}
          onCancel={() => setReview(null)}
        />
      )}
    </>
  )
}
