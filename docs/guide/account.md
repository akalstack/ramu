# Ramu account and settings backup

The Ramu account is optional and free; everything works without it. Signing in adds:

- **Settings backups** that only your own devices can open.
- **Your hosts:** a phone or computer on the same account finds your hosts without their address, and pairs once you allow it on the host or on a device already paired with it.

Akalstack runs the account at `account.akalstack.com`.

## Signing in

Choose **Sign in** in **Settings → Ramu account** on the desktop or phone, or run `ramu account login` on a host over SSH. Ramu shows a short code and opens the sign-in page. Sign in with GitHub, Google or a passkey, check the code matches, and choose **Approve**. No password is stored, and the identity provider's token is not kept.

**Settings → Ramu account** shows the account, **Sign out** (this device only) and **Delete account…**, which removes every backup, listed host and sign-in at once.

A device stays signed in while you use it: Ramu replaces its sign-in with a new one every 30 days by itself. The account ends a sign-in that goes unused for 90 days.

Each sign-in belongs to one device. If you copy a computer or phone to another one with its credential store, such as with a migration tool or a full backup, and use Ramu on both, the account takes the second for a stolen copy and signs both out. Sign in again on each. Restoring a device from an older backup can sign it out in the same way.

The notice then says that the account was used from a copy of the sign-in, and points to [your sign-ins](https://account.akalstack.com/devices). If you didn't copy or restore a device, someone else may have the sign-in: check that list and end what you don't know.

### When the account signs a device out

The account can end a sign-in. Ramu asks the account a second time before it believes that, so a network failure or a fault at the account never signs you out: offline, you stay signed in.

- **A host** then shows **The Ramu account signed … out** with the date and **Sign in** in **Needs you**, on the desktop and on phones paired with it, and in **Settings → Ramu account** on that host. `ramu account status` says it too. The notice goes once the host is signed in again, and never shows after you choose **Sign out** yourself.
- **A phone** says so when it happens, then at the top of **Settings** and in **Settings → Ramu account**.

Until you sign in again, backups to the account, theme sync and Your hosts are stopped on that device. Ramu Link keeps running until Ramu next starts on that host. Paired devices keep working, and so do backups to your GitHub. Sign in to the same account and the host goes back under Your hosts if it was listed there, also when an older Ramu was running when the sign-in ended; with another account you list it yourself.

## Backing up settings

**Back up settings** in **Settings → Ramu account** has two destinations; use either or both:

- **To your Ramu account:** one slot per host, keeping the last 30 versions. A host backs up a few seconds after a setting changes. While the host is signed out, Settings says it is not backed up to the account; signing in again backs it up.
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
