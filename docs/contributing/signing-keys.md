# Signing keys

What Ramu signs or checks, who holds each private key, and how to replace one. Never put a private key in this repository, a log, an issue or a chat with an agent.

## Every signature

"Installed copies" says what happens to a Ramu someone already has when the key changes.

| Signature | Private key | Installed copies |
| --- | --- | --- |
| **Plugin index** commits (`BUILT_IN_INDEX_KEYS` in `apps/server/src/plugins/indexKeys.ts`) | Maintainer, SSH Ed25519 | [Follow the new key](#the-plugin-index) by themselves. Versions before 1.1.0 know one key: they refuse the index until updated, and keep the plugins they have. |
| **A plugin in another repository** (`signingKey` in its index entry) | The plugin's author | Read the key from the signed index each time, so an index commit changes it. |
| **Mac app** (Developer ID and notarization) | Maintainer, certificate from Apple | Squirrel.Mac accepts an update signed by the same Apple team, so a new certificate of that team works. Another team means installing by hand. |
| **Windows app and AppImage updates** | None: unsigned | Checked against the release's `SHA256SUMS`, fetched over HTTPS from the same GitHub release. Whoever can publish there can update these copies. |
| **APT and DNF** repository indexes | GitHub secret `LINUX_REPO_GPG_KEY`, PGP Ed25519 | APT keeps one key file from the day Ramu was installed; DNF asks before it imports a new one. [Steps below](#the-linux-repositories). |
| **npm** package and provenance | npm and Sigstore, from the workflow's identity | Nothing of Ramu's to replace. |
| **Homebrew, winget, AUR** | None: a SHA-256 in each manifest. The tap token and the AUR SSH key only allow publishing. | Nothing to replace on a computer. |
| **Flathub** | Flathub | Nothing of Ramu's to replace. |
| **Phone app** | Apple; Google for Play installs, with an upload key in EAS | The stores handle it. A reset upload key doesn't reach phones. |
| **Computer use helper** (Open Computer Use) | Its developer | An update must be signed by the same Apple team as the installed one, and match npm's hash. |
| **Device proof** (`packages/shared/src/deviceProof.ts`) | Each phone or desktop, Ed25519, in its credential store | One key per device. Remove a lost device on the host and pair again. |
| **Host proof** and nearby announcements (`hostProof.ts`, `presence.ts`) | None: HMAC-SHA256 with the device's token | The token is renewed weekly. |
| **Ramu account, Ramu Link** | None: random tokens the service looks up; a tunnel's secret stays on its host | Each device replaces its account token every 30 days. To replace one now, sign out and in again. Apps check no signature from the service. |
| **Push notifications** | Expo's; for Live Activities the Apple key in Ramu Link's `APNS_KEY`, or a host's own `RAMU_APNS_*` | Phones check nothing of Ramu's. Make a new key at Apple, replace the secret, then revoke the old key. |
| **Webhooks** (routines, GitHub App) | A secret shared with the sender | Change it on both sides. |

## The plugin index

A copy of Ramu trusts a short list of keys. It starts from the list built into it, then follows `keys/2.json`, `keys/3.json` and so on in the index:

- Each list replaces the one before, and counts only when a key marked `keys` in the previous list signed it. A key left out is retired.
- No list is skipped, and a copy never goes back to an older one. It keeps the signed lists it accepted and checks them again at each start.
- A key's `id` is its SHA-256 fingerprint, and `algorithm` is its kind. A copy ignores kinds it doesn't know. When it knows none that may sign the index, it refuses the index and asks for an update of Ramu.
- A newer built-in list wins over saved lists that don't follow from it, so a release brings back copies that a thief moved to their own key.

`uses` is `index` for signing commits, `keys` for signing the next list, or both. While the index's key is the only one it has both, so losing it still means a new release. **An offline key fixes that; make one before 1.1.0 ships.**

### Make the offline key

Do this yourself, on a computer you trust, outside any agent session.

1. Plug in an empty USB stick and make the key there, with a long passphrase:

   ```sh
   ssh-keygen -t ed25519 -C 'Akalstack offline key' -f /Volumes/<stick>/ramu-offline
   ```

2. Copy `ramu-offline` to a second stick. Keep the sticks in two places and the passphrase in your password manager. The file must never be on a computer's disk, in a backup or in GitHub's secrets.
3. Get the two public values, which are safe to share: `cat ramu-offline.pub` and `ssh-keygen -lf ramu-offline.pub`.
4. In `BUILT_IN_INDEX_KEYS`, add the key and take `keys` away from the index's key:

   ```ts
   { name: 'Akalstack plugin index', …, uses: ['index'] },
   { name: 'Akalstack offline key', id: 'SHA256:…', algorithm: 'ssh-ed25519', key: 'AAAA…', uses: ['keys'] },
   ```

5. If no release or release candidate has contained a list yet, keep `version: 1`. Otherwise set `version: 2` and publish the same list as `keys/2.json`, signed with the index's key, as below.

### Change the list

1. In a checkout of `ramu-plugins`, write `keys/<next number>.json` with every key that stays or is new:

   ```json
   {
     "format": 1,
     "version": 2,
     "keys": [
       { "name": "Plugin index 2027", "id": "SHA256:…", "algorithm": "ssh-ed25519", "key": "AAAA…", "uses": ["index"] },
       { "name": "Offline key", "id": "SHA256:…", "algorithm": "ssh-ed25519", "key": "AAAA…", "uses": ["keys"] }
     ]
   }
   ```

   `key` is the middle part of the `.pub` line, and `id` is what `ssh-keygen -lf` prints for it.

2. Sign the file with a key the current list marks `keys`. To add another signature, run it again with the other key; one that copies trust is enough:

   ```sh
   ssh-keygen -Y sign -n ramu-index-keys -f /Volumes/<stick>/ramu-offline < keys/2.json >> keys/2.json.sig
   ```

3. Commit both files, signed with a key marked `index` in the **new** list. Don't push yet.
4. Check the commit the way installed copies will, from this repository: `node scripts/release/index-keys.mjs <ramu-plugins checkout>`. When it passes, push. Never edit or delete a published list: copies that were off for years walk through all of them.
5. Put the same list in `BUILT_IN_INDEX_KEYS` for the next release.

### When a key is lost or leaked

| Key | Lost | Leaked |
| --- | --- | --- |
| Index | Make a new one; the offline key signs a list with it. | The same, at once. Check who can push to `ramu-plugins`, then release Ramu: a copy that is kept from seeing the new list trusts the old key until it is updated. |
| Offline | Release Ramu with a new offline key built in. Older copies go on with the index's key, which can no longer be replaced for them. | At once, before the thief can: use the leaked key to sign a list with a new offline key in its place, push it, then release Ramu with that list built in. |
| Index, with no offline key yet | Release Ramu with a new list built in. Older copies refuse the index. | At once, before the thief can: use the leaked key to sign a list with a new index key and an offline key, push it, then release Ramu with that list built in. |

A release brings back every copy that installs it. Only a list you publish first protects copies that never update.

### A plugin author's key

Change `signingKey` and `sha` in the plugin's entry together, in one signed index commit, after the review the index's `CONTRIBUTING.md` asks for.

## The Linux repositories

APT reads `/usr/share/keyrings/ramu.gpg`, which the installer saved once. A copy can only move to a key that file already holds, so add a spare before you need it:

1. Make a spare PGP key the way you made the offline key, and keep it offline.
2. Export both **public** keys into `apps/site/public/ramu.gpg` (binary) and `ramu.asc` (armored), and update the fingerprints in the [install guide](../guide/install.md). New installs trust both from then on.

To replace the key in use:

1. If the old key isn't leaked, sign with both for as long as you can: pass `--local-user` twice to each `gpg` call in `scripts/release/linux-repo.sh`. Try `apt update` and `dnf makecache` in containers holding only the old key, then only the new one.
2. Make sure `ramu.gpg` and `ramu.asc` hold the new public key, put its private key in `LINUX_REPO_GPG_KEY`, and run the **Linux repositories** workflow with the current tag and **force** on. Without it, indexes that already offer the release keep their old signature.
3. Check that `gpg --verify` names the new key for `https://getramu.dev/apt/dists/stable/InRelease`, and only then take a leaked key out of `ramu.gpg` and `ramu.asc`.
4. Computers with only the old key stop at `apt update`. Tell people to run the installer again, which saves the current file.

## The Mac app

1. Make a new **Developer ID Application** certificate in the same Apple team, and put it in `MACOS_CERTIFICATE_P12` and `MACOS_CERTIFICATE_PASSWORD`.
2. Build a release candidate and update an installed copy to it before you publish.
3. Revoke the old certificate at Apple only if it leaked: that can stop copies signed with it from opening.

A new team also needs `team_id` in `scripts/install.sh` changed and the app installed by hand.

## Device proofs

There is no key of Ramu's here. A device and a host can move to another kind of key at a renewal, which the device already proves with its current key; the rules are at the top of `deviceProof.ts`. A device keeps sending its Ed25519 key, so hosts from 1.1.0 on keep working.

## Post-quantum signatures

Ramu's signatures are Ed25519 or chosen by others, and a signature can't be broken in hindsight the way recorded encrypted traffic can. Moving later needs:

- **Plugin index lists:** a second entry in `KINDS` in `indexKeys.ts`, for example `ssh-mldsa44-ed25519` (OpenSSH 10.6), which holds as long as either of its two parts does. Old copies ignore it, so both kinds can be in one list. Each later list must still carry a signature by a key old copies know, or they stop there; and since one trusted key is enough, new copies gain nothing until the Ed25519 keys are gone from the list they use.
- **Plugin index commits:** a commit carries one signature, and Git checks it with the computer's own `ssh-keygen`. Ramu would check the new kind itself, and newer versions would read a branch signed with it while the main branch stays signed with Ed25519 for older ones. Git's own SHA-1 commit names would need replacing too.
- **Device proofs:** a proof kind for ML-DSA, support for it in the phone and desktop, and the exchange at renewal. A 1.1.0 host reads at most 4 KB when a device renews, so the new public key must fit in that beside the old one.
- **Everything else** waits for Apple, npm, Google, Debian, Fedora and Flathub.
