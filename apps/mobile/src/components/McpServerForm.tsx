import * as Clipboard from 'expo-clipboard'
import { useRef, useState } from 'react'
import { View } from 'react-native'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { ClipboardPaste, Plus, X } from '../icons'
import { useSay } from '../i18n'
import {
  addMcpServer,
  emptyMcpForm,
  mcpFormProblem,
  mcpFormsFromJson,
  type HostCall,
  type McpForm,
  type McpPair,
  messageOf,
} from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { Button, Card, IconButton, SectionLabel, Segmented, Sheet, T, TextField } from './ui'

/**
 * Add server, as a sheet of grouped fields: its name, then the command it runs (with one row per argument) or its
 * address, then the keys it needs, stored on the host as secrets. Paste config fills the form from a JSON block copied
 * from a server's instructions; a block with several servers is reviewed and added one after another.
 */
export function McpServerForm({
  open,
  hostId,
  folder,
  onClose,
  onAdded,
}: {
  open: boolean
  hostId: string
  /** Where a command runs unless the person says otherwise: a folder this host's projects live in. */
  folder: string
  onClose: () => void
  /** Told for each server added, with why its keys could not be saved, and whether another one follows. */
  onAdded: (connection: McpConnectorConnection, problem: string | undefined, more: boolean) => void
}) {
  const say = useSay()
  const store = useStore()
  const [form, setForm] = useState<McpForm>(() => emptyMcpForm(folder))
  // Further servers from a pasted config, each reviewed after the one before is added.
  const [queue, setQueue] = useState<McpForm[]>([])
  const [total, setTotal] = useState(0)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const latest = useRef(store)
  latest.current = store
  const call: HostCall = (method, ...args) => latest.current.invoke(hostId, method, ...args)
  const reset = () => {
    setForm(emptyMcpForm(folder))
    setQueue([])
    setTotal(0)
    setTried(false)
    setError('')
  }
  const close = () => {
    reset()
    onClose()
  }
  const problem = mcpFormProblem(form)
  const paste = async () => {
    setError('')
    try {
      const forms = mcpFormsFromJson(await Clipboard.getStringAsync(), folder)
      setForm(forms[0]!)
      setQueue(forms.slice(1))
      setTotal(forms.length)
      setTried(false)
    } catch (reason) {
      setError(say(messageOf(reason)))
    }
  }
  const submit = async () => {
    setTried(true)
    if (problem) return
    setBusy(true)
    setError('')
    try {
      const { connection, problem: notSaved } = await addMcpServer(call, form)
      showToast(say('{0} added', { 0: connection.name }), undefined, { success: true })
      const [next, ...rest] = queue
      onAdded(connection, notSaved, !!next)
      if (next) {
        setForm(next)
        setQueue(rest)
        setTried(false)
        return
      }
      reset()
      onClose()
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }
  const set = (change: Partial<McpForm>) => setForm((current) => ({ ...current, ...change }))
  const setArg = (index: number, value: string) =>
    set({ args: form.args.map((arg, at) => (at === index ? value : arg)) })
  const setPair = (index: number, change: Partial<McpPair>) =>
    set({ secrets: form.secrets.map((pair, at) => (at === index ? { ...pair, ...change } : pair)) })
  const address = form.kind === 'address'
  return (
    <Sheet open={open} onClose={close} title={say('Add server')} presentation="screen">
      <View style={{ paddingBottom: space.xl, gap: space.xs }}>
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          <View style={{ flexDirection: 'row' }}>
            <Button
              kind="secondary"
              icon={ClipboardPaste}
              title={say('Paste JSON config')}
              accessibilityHint={say('Fills the form from a config you copied')}
              disabled={busy}
              onPress={() => void paste()}
            />
          </View>
          {total > 1 ? (
            <T size={font.caption} tone="text2">
              {say('Server {0} of {1} from your config', { 0: total - queue.length, 1: total })}
            </T>
          ) : null}
        </View>
        <SectionLabel>{say('Server')}</SectionLabel>
        <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
          <TextField
            label={say('Name')}
            value={form.name}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="github"
            onChangeText={(name) => set({ name })}
          />
          <Segmented
            value={form.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { key: 'command', label: say('Command') },
              { key: 'address', label: say('Address') },
            ]}
          />
          {address ? (
            <TextField
              label={say('Address')}
              value={form.url}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://mcp.example.com/mcp"
              help={say('A server on the web. If it asks you to sign in, you do that next.')}
              onChangeText={(url) => set({ url })}
            />
          ) : (
            <>
              <TextField
                label={say('Command')}
                value={form.command}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="/usr/local/bin/npx"
                help={say('Its full path on the host.')}
                onChangeText={(command) => set({ command })}
              />
              <TextField
                label={say('Runs in')}
                value={form.folder}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="/Users/me/code"
                onChangeText={(value) => set({ folder: value })}
              />
            </>
          )}
        </Card>
        {address ? null : (
          <>
            <SectionLabel
              right={
                <Button
                  kind="ghost"
                  size="sm"
                  icon={Plus}
                  title={say('Add argument')}
                  onPress={() => set({ args: [...form.args, ''] })}
                />
              }
            >
              {say('Arguments')}
            </SectionLabel>
            {form.args.length ? (
              <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.s }}>
                {form.args.map((arg, index) => (
                  <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                    <TextField
                      value={arg}
                      autoCapitalize="none"
                      autoCorrect={false}
                      accessibilityLabel={say('Argument {0}', { 0: index + 1 })}
                      placeholder={index ? '' : '-y'}
                      style={{ flex: 1 }}
                      onChangeText={(value) => setArg(index, value)}
                    />
                    <IconButton
                      icon={X}
                      label={say('Remove argument {0}', { 0: index + 1 })}
                      onPress={() => set({ args: form.args.filter((_, at) => at !== index) })}
                    />
                  </View>
                ))}
              </Card>
            ) : null}
          </>
        )}
        <SectionLabel
          right={
            <Button
              kind="ghost"
              size="sm"
              icon={Plus}
              title={address ? say('Add header') : say('Add variable')}
              onPress={() => set({ secrets: [...form.secrets, { name: '', value: '' }] })}
            />
          }
        >
          {address ? say('Headers') : say('Environment')}
        </SectionLabel>
        {form.secrets.length ? (
          <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
            {form.secrets.map((pair, index) => (
              <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
                <View style={{ flex: 1, gap: space.s }}>
                  <TextField
                    value={pair.name}
                    autoCapitalize="none"
                    autoCorrect={false}
                    accessibilityLabel={say('Name {0}', { 0: index + 1 })}
                    placeholder={address ? 'Authorization' : 'API_KEY'}
                    onChangeText={(name) => setPair(index, { name })}
                  />
                  <TextField
                    value={pair.value}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="password"
                    accessibilityLabel={say('Value of {0}', { 0: pair.name || index + 1 })}
                    placeholder={say('Value')}
                    onChangeText={(value) => setPair(index, { value })}
                  />
                </View>
                <IconButton
                  icon={X}
                  label={say('Remove {0}', { 0: pair.name || index + 1 })}
                  onPress={() => set({ secrets: form.secrets.filter((_, at) => at !== index) })}
                />
              </View>
            ))}
          </Card>
        ) : null}
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>
          {say('Values are stored on the host as secrets and never shown again.')}
        </T>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.l, gap: space.s }}>
          {(tried && problem) || error ? (
            <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
              {error || say(problem ?? '')}
            </T>
          ) : null}
          <Button
            size="lg"
            title={busy ? say('Adding…') : say('Add server')}
            busy={busy}
            onPress={() => void submit()}
          />
          <T size={font.caption} tone="text2">
            {say('It is offered to every agent and turned on for each signed-in login.')}
          </T>
        </View>
      </View>
    </Sheet>
  )
}
