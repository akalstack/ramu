# Ramu account and settings backup

The Ramu account is optional and free; everything works without it. Signing in adds:

- **Settings backups** that only your own devices can open.
- **Your hosts:** a phone or computer on the same account finds your hosts without their address, and pairs once you allow it on the host or on a device already paired with it.

Akalstack runs the account at `account.akalstack.com`.

## Signing in

Choose **Sign in** in **Settings → Ramu account** on the desktop or phone, or run `ramu account login` on a host over SSH. Ramu shows a short code and opens the sign-in page. Sign in with GitHub, Google or a passkey, check the code matches, and choose **Approve**. No password is stored, and the identity provider's token is not kept.

**Settings → Ramu account** shows the account, **Sign out** (this device only) and **Delete account…**, which removes every backup, listed host and sign-in at once.

## Backing up settings

**Back up settings** in **Settings → Ramu account** has two destinations; use either or both:

- **To your Ramu account:** one slot per host, keeping the last 30 versions. A host backs up a few seconds after a setting changes.
- **To a private gist on your GitHub:** the same sealed file in a private gist, no Ramu account needed.

A backup holds the same settings as **Export settings** ([Moving settings](identities.md#moving-settings)). Paths, credentials, tokens and workspace state are never included, so a restored machine asks only for keys.

Backups are encrypted on the host with a random backup key before they leave it. The first time, Ramu shows a **recovery code** once: keep it in a password manager. Without any of your devices and without the code, the backups cannot be opened. **New recovery code** replaces the code; the backup key stays the same.

Your kept themes are backed up the same way and shared between your devices ([Themes](themes.md#your-themes-on-every-device)).

## Restoring

A new host's setup offers **Restore your settings?**, from a backup or from another host. **Restore…** in **Settings → Ramu account** first needs the backup key, either:

- **Approve on another device:** a device that has the key shows the request. Check that the six-digit number matches on both screens, then **Approve**. The account only relays sealed messages it cannot read. Both devices need a current Ramu: with an older one the handover stops and nothing is sent, so update it or use the recovery code.
- **The recovery code.**

Then pick a backup. A review lists every change, and nothing changes until **Restore**.

The phone backs up its own preferences (appearance, text size, language, themes, layout) in its own slot and offers to restore them on a new phone.

## Your hosts

On each host, **Settings → Hosts and phones → Devices on your Ramu account → Let devices on my Ramu account ask to connect** lists the host in your account. Your signed-in devices then find it and ask to pair.

Signing in to the account is never enough to get in. A device that asks shows a six-digit number, and waits until you compare it and allow it:

- **On the host:** the dialog Ramu shows there, or `ramu pair --requests` and `ramu pair --approve <code>` on one with no desktop.
- **On a phone or computer already paired with the host** that may manage its devices, under **Devices**.

A request waits five minutes. The host and your paired phones are told about every new device, and **Remove** ends it. Devices already paired keep working. Off, the host is not listed, and devices pair with a code as usual.

While listed, your other hosts on the account can also link to it for their agents ([linked hosts](working-with-agents.md#on-another-host)). They wait for your approval the same way. **Let hosts on my Ramu account ask to link** under **Linked hosts** turns asking off.

The account learns a listed host's name and id, never its address. A device asks only when you choose **Pair** on a listed host, then connects directly and checks the host's identity. The host must be reachable from other devices (**This network** or **Anywhere** under **Reachable from**).
