import { ShieldAlert } from '@/icons'
import { InlineNote } from '@/components/inline-note'
import { FORGE_FEATURE_TEXT, FORGE_SCOPES, FORGE_SERVICE_NAME, featuresOf } from '@ramu/shared/forgeScopes'
import type { ForgeService } from '@ramu/shared/types'
import { t } from '../i18n'

const featureList = (host: ForgeService, scope: string) =>
  featuresOf(host, scope)
    .map((feature) => t(FORGE_FEATURE_TEXT[feature]))
    .join(', ')

/** Every scope Ramu uses on a service and what each one is for, so the token made once has all of them. */
export function ScopeList({ host }: { host: ForgeService }) {
  return (
    <div className="flex flex-col gap-1 text-caption">
      <span className="text-muted-foreground">{t('Permissions Ramu uses')}</span>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {FORGE_SCOPES[host].map((entry) => (
          <li key={entry.scope} className="flex flex-wrap items-baseline gap-x-2">
            <code className="font-mono text-foreground">{entry.scope}</code>
            {entry.required && <span className="text-muted-foreground">{t('Needed')}</span>}
            <span className="min-w-0 flex-1 basis-48 text-muted-foreground">{featureList(host, entry.scope)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A connected token that lacks scopes Ramu uses: each missing one and what stops working without it. */
export function MissingScopes({
  host,
  missing,
  account,
}: {
  host: ForgeService
  missing: readonly string[]
  account?: string | null
}) {
  if (!missing.length) return null
  return (
    <InlineNote icon={<ShieldAlert />} className="mx-4 mb-3 items-start">
      <span className="block text-foreground">
        {account
          ? t('The {host} token for {account} is missing {scope}', {
              host: FORGE_SERVICE_NAME[host],
              account,
              scope: missing.join(', '),
            })
          : t('Your {host} token is missing {scope}', { host: FORGE_SERVICE_NAME[host], scope: missing.join(', ') })}
      </span>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {missing.map((scope) => (
          <li key={scope}>
            <code className="font-mono">{scope}</code>
            {' · '}
            {t('Needed for: {what}.', { what: featureList(host, scope) })}
          </li>
        ))}
      </ul>
      <span className="block">{t('Make a token with them and use Replace credential.')}</span>
    </InlineNote>
  )
}
