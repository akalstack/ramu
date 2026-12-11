import { useState } from 'react'
import { View } from 'react-native'
import type { ChecksStage } from '@ramu/shared/chat/deliveryTimeline'
import type { DeliveryAction } from '@ramu/shared/ship'
import { Check, CircleX, Pencil, Wrench } from '../icons'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Button, T, TextField, Toggle } from './ui'

type ChecksAction = Extract<DeliveryAction, { action: 'checks' }>

const commandsOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/**
 * The phone's controls for a delivery in a project with no checks, as on the desktop: set them up or deliver without
 * them, Cancel while Set up checks runs, and the checks it found with Use, Edit and Cancel.
 */
export function ChecksSetup({ stage, act }: { stage: ChecksStage; act: (action: ChecksAction) => Promise<void> }) {
  const { c } = useTheme()
  const say = useSay()
  const [running, setRunning] = useState<ChecksAction['choice'] | null>(null)
  const [always, setAlways] = useState(false)
  const [editing, setEditing] = useState<Record<string, string> | null>(null)
  const run = (action: ChecksAction) => {
    setRunning(action.choice)
    void act(action).finally(() => setRunning(null))
  }
  const busy = running !== null
  const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.s, marginTop: space.xs }

  if (stage.stage === 'finding')
    return (
      <View style={row}>
        <Button
          size="sm"
          kind="secondary"
          title={say('Cancel')}
          busy={running === 'cancel'}
          disabled={busy}
          onPress={() => run({ action: 'checks', choice: 'cancel' })}
        />
      </View>
    )

  if (stage.stage === 'ask')
    return (
      <View style={{ gap: space.s, marginTop: space.xs }}>
        <T size={font.caption} tone="text2">
          {say(
            'Checks run before work lands, so a change that breaks the build or the tests never reaches main. Ramu can find them in the build files and CI and try each once.',
          )}
        </T>
        <View style={row}>
          <Button
            size="sm"
            icon={Wrench}
            title={say('Set up checks')}
            busy={running === 'setup'}
            disabled={busy}
            onPress={() => run({ action: 'checks', choice: 'setup' })}
          />
          <Button
            size="sm"
            kind="secondary"
            title={say('Deliver without checks')}
            busy={running === 'skip'}
            disabled={busy}
            onPress={() => run({ action: 'checks', choice: 'skip', ...(always ? { always } : {}) })}
          />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <T size={font.caption} tone="text2" style={{ flex: 1 }}>
            {say('Don’t ask again for this project')}
          </T>
          <Toggle
            value={always}
            disabled={busy}
            onValueChange={setAlways}
            accessibilityLabel={say('Don’t ask again for this project')}
          />
        </View>
      </View>
    )

  const found = stage.proposals.reduce((count, proposal) => count + proposal.checks.length, 0)
  const edited = editing
    ? stage.proposals.map((proposal) => ({
        repoId: proposal.repoId,
        checks: commandsOf(editing[proposal.repoId] ?? ''),
      }))
    : null
  const usable = edited ? edited.some((item) => item.checks.length > 0) : found > 0
  return (
    <View style={{ gap: space.s, marginTop: space.xs }}>
      {stage.proposals.map((proposal) => (
        <View key={proposal.repoId} style={{ gap: space.xs }}>
          {stage.proposals.length > 1 ? (
            <T size={font.caption} weight="600">
              {proposal.repo}
            </T>
          ) : null}
          {proposal.error ? (
            <T size={font.caption} tone="bad">
              {proposal.error}
            </T>
          ) : null}
          {editing ? (
            <TextField
              label={say('Commands for {0}, one per line, run in order', { 0: proposal.file })}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              value={editing[proposal.repoId] ?? ''}
              onChangeText={(text) => setEditing({ ...editing, [proposal.repoId]: text })}
            />
          ) : (
            <>
              {proposal.tried.map((check) => (
                <View key={check.command} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  {check.ok ? (
                    <Check size={12} color={c.ok} accessibilityLabel={say('Passed')} />
                  ) : (
                    <CircleX size={12} color={c.bad} accessibilityLabel={say('Failed, left out')} />
                  )}
                  <T size={font.caption} tone={check.ok ? 'text' : 'text3'} mono numberOfLines={1} style={{ flex: 1 }}>
                    {check.command}
                  </T>
                </View>
              ))}
              {proposal.diff ? (
                <View
                  style={{ backgroundColor: c.fill, borderRadius: radius.s, padding: space.s }}
                  accessibilityLabel={say('Change to {0}', { 0: proposal.file })}
                >
                  {proposal.diff.split('\n').map((line, index) => (
                    <T
                      key={index}
                      size={font.caption}
                      mono
                      tone={line.startsWith('+') ? 'ok' : line.startsWith('-') ? 'bad' : 'text3'}
                    >
                      {line}
                    </T>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </View>
      ))}
      <View style={row}>
        <Button
          size="sm"
          icon={Check}
          title={say('Use these checks')}
          busy={running === 'use'}
          disabled={busy || !usable}
          onPress={() => run({ action: 'checks', choice: 'use', ...(edited ? { edited } : {}) })}
        />
        {!editing ? (
          <Button
            size="sm"
            kind="secondary"
            icon={Pencil}
            title={say('Edit')}
            disabled={busy}
            onPress={() =>
              setEditing(
                Object.fromEntries(stage.proposals.map((proposal) => [proposal.repoId, proposal.checks.join('\n')])),
              )
            }
          />
        ) : null}
        <Button
          size="sm"
          kind="ghost"
          title={say('Cancel')}
          busy={running === 'cancel'}
          disabled={busy}
          onPress={() => run({ action: 'checks', choice: 'cancel' })}
        />
      </View>
    </View>
  )
}
