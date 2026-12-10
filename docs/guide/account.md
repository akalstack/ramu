# Ramu account and settings backup

The Ramu account is optional and free; everything works without it. Signing in adds:

- **Settings backups** that only your own devices can open.
- **Your hosts:** a phone or computer on the same account connects to your hosts without a code, only where you allowed it on the host.

Akalstack runs the account at `account.akalstack.com`.

## Signing in

Choose **Sign in** in **Settings → Accounts** (desktop), **Settings → Ramu account** (phone), the **While you're away** setup step, or run `ramu account login` on a host over SSH. Ramu shows a short code and opens the sign-in page. Sign in with GitHub, Google or a passkey, check the code matches, and choose **Approve**. No password is stored, and the identity provider's token is not kept.

**Settings → Accounts** shows the account, **Sign out** (this device only) and, under **Advanced**, **Delete account…**, which removes every backup, listed host and sign-in at once.

## Backing up settings

**Back up settings** in **Settings → Accounts** has two destinations; use either or both:

- **To your Ramu account:** one slot per host, keeping the last 30 versions. A host backs up a few seconds after a setting changes.
- **To a private gist on your GitHub:** the same sealed file in a private gist, no Ramu account needed.

A backup holds the same settings as **Export settings** ([Moving settings](identities.md#moving-settings)). Paths, credentials, tokens and workspace state are never included, so a restored machine asks only for keys.

Backups are encrypted on the host with a random backup key before they leave it. The first time, Ramu shows a **recovery code** once: keep it in a password manager. Without any of your devices and without the code, the backups cannot be opened. **New recovery code** under **Advanced** replaces it.

Your kept themes are backed up the same way and shared between your devices ([Themes](themes.md#your-themes-on-every-device)).

## Restoring

A new host's setup offers **Restore your settings?**, from a backup or from another host. **Restore…** in **Settings → Accounts** first needs the backup key, either:

- **Approve on another device:** a device that has the key shows the request. Check that the six-digit number matches on both screens, then **Approve**. The account only relays sealed messages it cannot read.
- **The recovery code.**

Then pick a backup. A review lists every change, and nothing changes until **Restore**.

The phone backs up its own preferences (appearance, text size, language, themes, layout) in its own slot and offers to restore them on a new phone.

## Your hosts

On each host, **Settings → Hosts and phones → Devices on your Ramu account** decides whether your signed-in devices may connect:

- **Connect devices on my Ramu account:** devices on the same account pair with full access, and the host tells you each time. **Connect them view-only** under **Advanced** limits them.
- **Ask me first:** the host shows each request with a six-digit number to match, and you choose the access.
- Off: the host is not listed, and devices pair with a code as usual.

While listed, your other hosts on the account can also link to it for their agents ([linked hosts](working-with-agents.md#on-another-host)). **Hosts on my Ramu account link without asking** under **Linked hosts** turns that off.

The account learns a listed host's name and id, never its address. Devices on the account add listed hosts on their own, then connect directly and check the host's identity. The host must be reachable from other devices (**This network** or **Anywhere** under **Reachable from**). A device you removed must be approved at the host again.
