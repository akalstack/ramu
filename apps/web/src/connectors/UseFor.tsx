import { useEffect, useState } from 'react'
import { Check } from '@/icons'
import { CHAT_APPS_PLACE, chatAppName } from '@ramu/shared/chatAppTools'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { ProviderIcon } from '../models/ProviderIcon'
import type { AgentProvider, ChannelsSummary, Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS } from '@/components/button-classes'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'

/**
 * Where a skill or server is used: `''` for every thread, a project id, or `CHAT_APPS_PLACE` for only the chat apps in
 * `channels`.
 */
export interface UseChoice {
  providers: AgentProvider[]
  place: string
  channels: string[]
}

export const EVERY_USE: UseChoice = { providers: [...AGENT_PROVIDERS], place: '', channels: [] }

/** A linked chat app as a Where choice names it. */
export interface ChatAppChoice {
  id: string
  name: string
}

/**
 * The chat apps linked on the host `invoke` reaches, read once per host; none on a host without chat apps, or one too
 * old to have them.
 */
export function useChatApps(invoke: (method: 'channels.list') => Promise<ChannelsSummary>): ChatAppChoice[] {
  const [apps, setApps] = useState<ChatAppChoice[]>([])
  useEffect(() => {
    let live = true
    invoke('channels.list').then(
      ({ channels, inAppChat }) => {
        const linked = channels.filter((channel) => channel.account)
        if (live)
          setApps([
            ...linked.map((channel) => ({ id: channel.id, name: chatAppName(channel, linked) })),
            // The person's chats inside the app are a chat place too, so a server or skill can be kept to them.
            ...(inAppChat ? [{ id: IN_APP_CHAT_ID, name: t('Chat in Ramu') }] : []),
          ])
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [invoke])
  return apps
}

/**
 * Which agents use a skill or MCP server and in which projects, chosen the same way when it is installed and
 * changed the same way after. Every agent and every project is the default, since most tools help everywhere and a
 * narrower choice is easy to make here later.
 */
export function UseFor({
  value,
  onChange,
  projects,
  chatApps = [],
  disabled,
  placeLocked,
}: {
  value: UseChoice
  onChange: (value: UseChoice) => void
  projects: Project[]
  /** Linked chat apps; with any, the person can keep it to chosen ones, as a Home Assistant server for WhatsApp. */
  chatApps?: ChatAppChoice[]
  disabled?: boolean
  /** Why the projects cannot be changed here, such as a connector's skill following its connector. */
  placeLocked?: string
}) {
  useLanguage()
  const every = value.providers.length === AGENT_PROVIDERS.length
  const inChatApps = value.place === CHAT_APPS_PLACE
  const alsoIn = chatApps.filter((app) => value.channels.includes(app.id)).map((app) => app.name)
  return (
    <fieldset
      className="m-0 flex min-w-0 flex-col gap-2.5 rounded-(--radius-s) border-0 bg-fill px-3 py-2.5"
      disabled={disabled}
    >
      <legend className="sr-only">{t('Who uses it')}</legend>
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-control text-foreground">{t('Agents')}</span>
          <span className="text-caption text-muted-foreground">
            {every ? t('Every agent') : t('{0} of {1}', { 0: value.providers.length, 1: AGENT_PROVIDERS.length })}
          </span>
        </span>
        <div role="group" aria-label={t('Agents')} className="flex flex-wrap gap-1.5">
          {AGENT_PROVIDERS.map((provider) => {
            const on = value.providers.includes(provider)
            return (
              <Button
                key={provider}
                size="sm"
                variant="ghost"
                aria-pressed={on}
                disabled={disabled || (on && value.providers.length === 1)}
                title={on && value.providers.length === 1 ? t('At least one agent uses it') : undefined}
                className={CHIP_CLASS}
                onClick={() =>
                  onChange({
                    ...value,
                    providers: on
                      ? value.providers.filter((entry) => entry !== provider)
                      : AGENT_PROVIDERS.filter((entry) => entry === provider || value.providers.includes(entry)),
                  })
                }
              >
                {on && <Check size={12} aria-hidden />}
                <ProviderIcon provider={provider} size={12} className={on ? '' : 'opacity-50'} />
                {providerName(provider)}
              </Button>
            )
          })}
        </div>
      </div>
      {placeLocked ? (
        <p className="m-0 text-caption text-muted-foreground">{placeLocked}</p>
      ) : (
        (projects.length > 0 || chatApps.length > 0) && (
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="text-control text-foreground">{t('Where it works')}</span>
              <Dropdown
                label={t('Where it works')}
                value={value.place}
                disabled={disabled}
                className="max-w-[60%] min-w-40 !bg-background"
                options={[
                  { value: '', label: t('Everywhere') },
                  ...projects.map((project) => ({ value: project.id, label: project.name })),
                  ...(chatApps.length ? [{ value: CHAT_APPS_PLACE, label: t('Only in chat apps') }] : []),
                ]}
                onChange={(place) =>
                  onChange({
                    ...value,
                    place,
                    // One linked app is the obvious choice; with several, every one starts chosen.
                    channels:
                      place === CHAT_APPS_PLACE && !value.channels.length
                        ? chatApps.map((app) => app.id)
                        : value.channels,
                  })
                }
              />
            </div>
            {inChatApps ? (
              <div role="group" aria-label={t('Chats')} className="flex flex-wrap gap-1.5">
                {chatApps.map((app) => {
                  const on = value.channels.includes(app.id)
                  const last = on && value.channels.length === 1
                  return (
                    <Button
                      key={app.id}
                      size="sm"
                      variant="ghost"
                      aria-pressed={on}
                      disabled={disabled || last}
                      title={last ? t('At least one chat app uses it') : undefined}
                      className={CHIP_CLASS}
                      onClick={() =>
                        onChange({
                          ...value,
                          channels: on
                            ? value.channels.filter((entry) => entry !== app.id)
                            : chatApps
                                .filter((entry) => entry.id === app.id || value.channels.includes(entry.id))
                                .map((entry) => entry.id),
                        })
                      }
                    >
                      {on && <Check size={12} aria-hidden />}
                      {app.name}
                    </Button>
                  )
                })}
              </div>
            ) : (
              value.place &&
              alsoIn.length > 0 && (
                <p className="m-0 text-caption text-muted-foreground">{t('Also in {0}', { 0: alsoIn.join(', ') })}</p>
              )
            )}
          </div>
        )
      )}
    </fieldset>
  )
}
