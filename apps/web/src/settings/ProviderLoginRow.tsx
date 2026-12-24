import { DragHandle } from '@/components/drag-handle'
import { useAccountNamesShown } from './accountNames'
import { maskEmailsIn } from '@ramu/shared/providers/accountLabel'
import { Input } from '@/components/desktop-input'
import { InlineAction, LocalInlineAction } from '@/components/inline-action'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { ConfirmFooter } from '../components/confirm-footer'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/dialog'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { KeyRound, LogIn, Pencil, Trash2 } from '@/icons'
import { useState } from 'react'
import { ACCOUNT_NAME_MAX, planName, type ProviderStatus } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { accountKey } from '@ramu/shared/identities'
import type { McpConnectorAccountReadiness } from '@ramu/shared/mcp'
import { t } from '../i18n'
import { ramu } from '../ipc'
import { SettingsField } from './SettingsScope'
import { useModelLimits } from './modelLimits'
import { limitLines, usageTone, type useAccountUsage } from './Usage'
import { usageLeftPercent } from '@ramu/shared/usage/presentation'
import { timeAgo } from '../Menu'
import { readinessLine, readinessTone } from './mcpReadinessView'
import { AccountIdentityPicker } from './AccountIdentity'

/** `name` is what is shown (the custom label with the sign-in email, or the default name); `defaultName` is the fallback; `label` is only a label the person gave. */
export type LoginRow = { id: string; name: string; defaultName?: string; label?: string; enabled?: boolean }

export function ProviderLoginRow({
  provider,
  row,
  position,
  state,
  accountUsage,
  signingIn,
  phase,
  onRetry,
  checking = false,
  sortable,
  onlyOn,
  onLogin,
  onApiKey,
  onToggleAccount,
  onRename,
  onRemove,
  mcpSharing,
}: {
  provider: AgentProvider
  row: LoginRow
  position: number
  state: NonNullable<ProviderStatus['signIn']>[string] | undefined
  accountUsage: ReturnType<typeof useAccountUsage>
  signingIn: boolean
  /** 'signing': its login is running; 'unsettled': it signed in but its account details did not load. */
  phase?: 'signing' | 'unsettled'
  onRetry?: () => void
  /** Its provider is being checked again; a login with no result yet (just added) says so. */
  checking?: boolean
  sortable: boolean
  /** The only login left on; it cannot be turned off or removed. */
  onlyOn: boolean
  onLogin: () => void
  /** Opens API-key sign-in; absent where the provider has none or this client cannot enter credentials. */
  onApiKey?: () => void
  onToggleAccount: (enabled: boolean) => void
  onRename: (name: string) => void
  onRemove: () => void
  /** MCP connector state for this login; absent hides it. Sharing itself is one switch for the provider. */
  mcpSharing?: {
    /** Whether the login can use the shared connections now, once known. */
    readiness?: McpConnectorAccountReadiness
    rechecking?: boolean
    onRecheck?: () => void
  }
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    disabled: !sortable,
  })
  const [renaming, setRenaming] = useState(false),
    [removing, setRemoving] = useState(false)
  const own = accountUsage.filter((r) => r.provider === provider && (r.accountId ?? 'default') === row.id)
  const limits = useModelLimits()
  const peak = state?.signedIn ? limits.provider(own, provider) : undefined
  const off = row.enabled === false
  // The sign-in detail may be the login's email, masked with the names while they are hidden.
  const namesShown = useAccountNamesShown('accounts')
  const rawDetail = state?.detail || state?.email
  const detail = rawDetail && !namesShown ? maskEmailsIn(rawDetail) : rawDetail
  const showDetail = detail && detail !== row.name && !row.name.endsWith(` · ${detail}`) && provider !== 'opencode'
  const refused = state?.planRefused ? ` · ${t('Plan not accepted in other apps')}` : ''
  const statusLine =
    phase === 'signing'
      ? t('Signing in…')
      : phase === 'unsettled'
        ? t('Signed in, but the account details did not load yet.')
        : !state
          ? checking
            ? t('Checking…')
            : ''
          : state.signedIn
            ? state.apiKey
              ? `${t('Signed in')} · ${t('API key')}${refused}`
              : `${t('Signed in')}${showDetail ? ` · ${detail}` : ''}${state.plan ? ` · ${planName(state.plan)}` : ''}${refused}`
            : // Why it is signed out, when the provider says (an expired or rejected key).
              t(state.detail ?? 'Not signed in')
  const renameStart = row.label ?? row.defaultName ?? ''
  const finishRename = (value: string) => {
    setRenaming(false)
    const next = value.trim()
    if (!row.label && next === row.defaultName) return
    if (next !== (row.label ?? '')) onRename(next)
  }
  return (
    <li
      ref={setNodeRef}
      className="relative flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5"
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : undefined,
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      <DragHandle
        ref={setActivatorNodeRef}
        aria-label={t('Drag {0} to change its priority', { '0': row.name })}
        title={t('Drag to reorder')}
        disabled={!sortable}
        {...attributes}
        {...listeners}
      />
      <span className="w-[18px] flex-none text-center text-caption text-muted-foreground tabular-nums">{position}</span>
      <span className={`flex min-w-0 flex-1 basis-40 flex-col text-left ${off ? 'opacity-60' : ''}`}>
        {renaming ? (
          <Input
            autoFocus
            aria-label={t('Account name (shown when account is hidden)')}
            placeholder={row.defaultName ?? t('Name shown when account is hidden')}
            title={t(
              'Only how Ramu shows this account; its sign-in stays the same. Leave it empty to use the default name.',
            )}
            defaultValue={renameStart}
            maxLength={ACCOUNT_NAME_MAX}
            onBlur={(event) => finishRename(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') {
                event.currentTarget.value = renameStart
                event.currentTarget.blur()
              }
            }}
          />
        ) : (
          <span className="flex items-center gap-1 min-w-0">
            <span className="truncate">{row.name}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="size-5 flex-none"
              aria-label={t('Rename {0}', { '0': row.name })}
              title={t('Rename…')}
              onClick={() => setRenaming(true)}
            >
              <Pencil size={12} />
            </Button>
          </span>
        )}
        {/* One status line: sign-in, then MCP readiness, with their actions trailing instead of on lines of their own. */}
        <span className="flex min-w-0 items-center gap-1.5 text-caption">
          <span
            className={`min-w-0 truncate ${state?.signedIn ? 'text-brand' : 'text-muted-foreground'}`}
            title={statusLine}
          >
            {statusLine}
          </span>
          {phase === 'unsettled' && onRetry && (
            <InlineAction className="flex-none" onClick={onRetry}>
              {t('Retry')}
            </InlineAction>
          )}
          {state && !state.signedIn && onApiKey && (
            // A key is the sign-in every provider's terms allow in other apps, so it is offered beside the plan login.
            <InlineAction className="flex-none" disabled={signingIn} onClick={onApiKey}>
              {t('Use an API key')}
            </InlineAction>
          )}
          {mcpSharing?.readiness && (
            <span
              className={`min-w-0 truncate ${readinessTone(mcpSharing.readiness.status) === 'warn' ? 'text-need' : readinessTone(mcpSharing.readiness.status) === 'ok' ? 'text-brand' : 'text-muted-foreground'}`}
              title={mcpSharing.readiness.reason}
            >
              {statusLine ? '· ' : ''}
              {readinessLine(mcpSharing.readiness, timeAgo)}
            </span>
          )}
          {state?.signedIn && state.upgradeUrl && (
            <LocalInlineAction
              className="flex-none"
              onClick={() => void ramu.invoke('app.openExternal', state.upgradeUrl!).catch(() => {})}
            >
              {t('Upgrade plan')}
            </LocalInlineAction>
          )}
          {mcpSharing?.readiness && mcpSharing.onRecheck && (
            <InlineAction
              className="flex-none"
              disabled={mcpSharing.rechecking}
              aria-label={t('Check MCP access again for {0}', { '0': row.name })}
              onClick={mcpSharing.onRecheck}
            >
              {mcpSharing.rechecking ? t('Checking…') : t('Check again')}
            </InlineAction>
          )}
        </span>
      </span>
      {/* The same controls in the same order on every row, so they line up down the list. */}
      <span className="ml-auto flex flex-none items-center gap-1.5">
        {peak && (
          <span
            className={`min-w-9 flex-none whitespace-nowrap text-right tabular-nums text-caption ${usageTone(peak) === 'bad' ? 'text-bad' : usageTone(peak) === 'warn' ? 'text-need' : 'text-muted-foreground'}`}
            title={limitLines(own)}
          >
            {peak.status === 'limited' ? t('Limited') : `${usageLeftPercent(peak) ?? 0}%`}
          </span>
        )}
        <AccountIdentityPicker accountKey={accountKey('provider', provider, row.id)} name={row.name} />
        <Button variant="secondary" size="sm" disabled={signingIn} onClick={onLogin}>
          <LogIn size={14} />
          {signingIn ? t('Finish sign-in in your browser…') : state?.signedIn ? t('Switch login') : t('Login')}
        </Button>
        {onApiKey && (
          <Button
            variant="ghost"
            size="icon-sm"
            className={`size-7 flex-none ${state?.apiKey ? 'text-brand' : 'text-muted-foreground'}`}
            aria-label={t('API key for {0}', { '0': row.name })}
            title={state?.apiKey ? t('Change or remove the API key') : t('Use an API key')}
            disabled={signingIn}
            onClick={onApiKey}
          >
            <KeyRound size={14} />
          </Button>
        )}
        <SettingsField
          path={`providerBinaries.${provider}.${row.id === 'default' ? 'defaultAccountEnabled' : 'accounts'}`}
        >
          {' '}
          <Switch
            aria-label={t('Turn account {0} on or off', { '0': row.name })}
            checked={!off}
            disabled={!off && onlyOn}
            onCheckedChange={onToggleAccount}
          />{' '}
        </SettingsField>
        {
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              className="flex-none"
              aria-label={t('Remove {0}', { '0': row.name })}
              title={
                !off && onlyOn
                  ? t('This is the only login turned on. Turn on another before removing it.')
                  : t('Remove')
              }
              disabled={!off && onlyOn}
              onClick={() => setRemoving(true)}
            >
              <Trash2 size={14} />
            </Button>
            <AlertDialog open={removing} onOpenChange={setRemoving}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t('Remove {0}?', { '0': row.name })}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t(
                      row.id === 'default'
                        ? 'It is removed from the list and no longer used. Threads on it need another account. The CLI stays signed in on this computer, and you can add it back below the list.'
                        : 'It is removed from the list and no longer used. Threads on it need another account. Its sign-in stays on this computer.',
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <ConfirmFooter label={t('Remove')} onConfirm={onRemove} />
              </AlertDialogContent>
            </AlertDialog>
          </>
        }
      </span>
    </li>
  )
}
