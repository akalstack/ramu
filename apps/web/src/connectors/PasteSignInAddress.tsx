import { useId, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Field, FieldLabel } from '@/components/ui/field'
import { t } from '../i18n'
import type { invoke as Invoke } from '../ipc'

/** Finishes a server's sign-in from the address its page ended on; throws when that address does not finish it. */
export async function finishSignInFrom(invoke: typeof Invoke, connectionId: string, address: string): Promise<void> {
  if (!(await invoke('mcpConnectors.completeSignIn', connectionId, address)))
    throw new Error(t('That address did not finish the sign-in. Copy it again after the page fails to load.'))
}

/**
 * A sign-in page opens on the computer in front of the person but returns to the one running the server. From any other
 * computer it fails to load there, and its address is pasted here instead.
 */
export function PasteSignInAddress({ onSubmit }: { onSubmit(address: string): void }) {
  const id = useId()
  const [address, setAddress] = useState('')
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t('Signed in on another device? Paste the address the page ended on')}</FieldLabel>
      <div className="flex gap-2">
        <Input
          id={id}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="http://127.0.0.1:…/callback?code=…"
          autoComplete="off"
        />
        <Button
          size="sm"
          disabled={!address.trim()}
          onClick={() => {
            onSubmit(address)
            setAddress('')
          }}
        >
          {t('Finish sign-in')}
        </Button>
      </div>
    </Field>
  )
}
