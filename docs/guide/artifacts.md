# Artifacts

An **artifact** is something an agent makes for you to keep: a Page you work with or a Doc you read. Ramu's chat and any thread can show one. It appears above the agent's reply with **Open**, is listed under **Artifacts** on the desktop and the phone, opens without its thread, changes by asking in any thread, and can keep records and use your host's AI when you allow it. Its controls run locally with no further model call.

For a quick choice, a short form or a status summary used once in the conversation, the agent shows a [card](working-with-agents.md#cards-in-a-thread) instead, drawn with the app's own controls.

## Kinds

The agent picks the kind from what you ask for. It shows as a mark on the artifact's row and card, and **Artifacts** on the desktop filters by it.

| Kind | What it is | Exports |
| --- | --- | --- |
| **Page** | HTML you work with or look at: a calculator, tracker, chart, report layout, mockup, deck, dashboard, game or small app | HTML, PDF |
| **Doc** | Writing to keep, such as a report, plan, spec or notes, in Markdown with tables, task lists, footnotes, Mermaid diagrams and pictures | Markdown, HTML, Word, PDF |

The host draws a doc into the same sandboxed frame as a page, in the app's light and dark colors, with no script or network. Mermaid is drawn with [Pele](https://pele.run). Versions, Compare, Restore, share links, **Open to anyone** and **Publish to the web** work for both kinds. **Export** on the desktop downloads the kind's formats. On the phone, the card's actions and the artifact's menu hand them to the share sheet.

Artifacts made before Ramu had these two kinds open as one of them. A diagram written in Mermaid becomes a doc holding it, and a deck, dashboard, design, motion or SVG diagram becomes a page that shows what its last version showed. A card artifact becomes a page listing and adding to the same records. Their versions, records and share links stay.

- **Made on the host:** PDF (printed by the host's headless browser with no network access) and Word (from a doc's Markdown, with the doc's own pictures in it. Other images keep their description, and only web and mail links stay links). Exports are kept with their version, so a repeat export is instant. An export is at most 10 MB.
- **Outline:** on the desktop, a doc with more than one heading has **Outline** in its toolbar, listing headings by level to jump to.
- **Editing a doc:** **Edit text** in a doc's toolbar on the desktop opens it as formatted text in the Markdown file editor (headings, lists, task lists, tables, links and code). A doc with footnotes or HTML opens as Markdown, which keeps them. On the phone, its menu opens it as formatted blocks (headings, paragraphs, list items, tasks you tick, quotes) edited in place, with bold, italic, code and links shown as formatting and their Markdown marks dimmed. Tables and code blocks stay as written. **Edit Markdown** opens the source on both. Your typing goes straight to the host, with no model turn.
  - **Save** makes a new version marked "Edited by you" with the device it was made on (such as "Edited by you on Ayu's iPhone"), so the agent's next revision builds on your words. If another version arrived meanwhile (from your other device or an agent), saving merges the two when they changed different lines, and the version says "merged with" the one it built on. When both changed the same lines, saving is refused and your text stays open. Lines you didn't change keep their Markdown as written.
  - A phone paired as a viewer can open your artifacts, and edit a doc's text through a link that lets them edit. A page changes only by asking an agent.
- **Pictures in a doc:** PNG or JPEG files kept with the version, such as ones `generate_image` made, shown where the Markdown places them. Formatted text on the desktop shows them while you edit, and your edited versions keep the ones the text still shows.

Records, AI and the other capabilities below are for pages.

## Who it belongs to

An artifact made in Ramu's chat is yours and in no project, unless you named a project when asking. One made in a thread belongs to that thread's project. Either way it has its own daily AI allowance.

An artifact has no timer of its own. To update one every morning or when something happens, ask for a [routine](background-work.md#routines) whose run changes it. Each run that changes it adds a version.

## In a thread

Each artifact appears as a card with its title, and its kind and version under it. **Expand** opens it full screen (on the phone, so does tapping the title), where a page on the desktop can switch width (Fit, Tablet, Phone). The card's menu has **Ask about this**, which adds the artifact, with its current values, to your next message; **View code**; **Reset** for a page; older **Versions**; and its exports. **Artifact** on a kept artifact's card (or **Open** in its menu) opens it as a tab beside the thread, with the same toolbar as under **Artifacts**. Its back arrow closes the tab.

Only the newest version's card is live. When the agent revises it, the older card collapses in place to one row (the title, "v2 · replaced by v4", what changed, and **Go to latest**). Expanding it shows that version read-only with **Restore**, which makes it the newest again. While the agent checks a revision, the live card says **Updating…**, and a revision that fails its checks leaves the current version alone and says why.

A revised card shows **Updated · v4** with the agent's one-line summary. **Compare** shows both versions side by side at phone or desktop width, with **Source changes** one click away. Values you entered carry over when the agent declared they keep the same meaning (**Undo** resets the new version to its defaults). Otherwise the card lists your earlier values to enter again. The phone works the same.

Artifacts run in an isolated, sandboxed frame with no access to your files or Ramu. They're offline unless the agent declared the exact HTTPS sites they need. On the phone they open in a separate private browser.

## Finding and opening artifacts

Ask for something to keep ("make me a page to split our trip costs") and the agent shows it as an artifact, or choose **Keep as artifact** on any card. **Make an artifact from this thread** (in a thread's More actions) asks the agent to turn what the thread found or built into a page.

**Artifacts** is a tab of **Work** on the desktop and in the phone's tabs. It lists every artifact on the hosts the sidebar's host filter shows, naming each one's host when there are several, newest first, pinned ones on top, searchable by title and by kind. However many there are, the next ones load as you scroll to the end. A project's menu lists its artifacts too. An artifact opens from the host that keeps it, full window on the desktop and full screen on the phone.

Saved values live on the host, so what you enter on the laptop is there on the phone. When two devices change it at once, the later one sees the other's values instead of overwriting them. The last version opened stays as a **Saved copy** while the host is away, never shown as current.

**Install as app** in a page's menu on the desktop (a doc has **Open in its own window** instead) adds it to this computer's applications, with its title and emoji as its name and icon: under **Applications › Ramu Apps** (and Launchpad) on macOS, in the Start menu under **Ramu Apps** on Windows, and in the applications menu on Linux. Opening it shows that artifact alone in a window of its own, always at its newest version, with its records, AI and live updates as in Ramu, and Ramu's main window stays hidden until you open Ramu itself. A thread the artifact starts opens in Ramu's main window. On Windows the window has its own taskbar button and icon; on macOS the Dock shows Ramu's icon while it's open. **App icon…** in the same menu gives it a picture instead of the emoji: **Choose picture…** crops one of yours to a square, and **Make with AI** asks the image generation chosen in Settings → Models → Abilities for one from the artifact's name, or from a few words you type. **Use emoji** goes back. The picture is kept with the artifact on its host, so every desktop that installs it shows the same icon. Renaming the artifact, changing its emoji or setting a picture updates the installed one the next time the artifact is shown, and **Uninstall app** removes it. **Open in its own window** opens the same window without installing anything. Nothing is published: it opens from your host as the artifact does in Ramu.

On the phone, **Add to Home Screen or share** shares a `ramu://artifact/…` link that opens it in Ramu. **Artifact settings** in its menu renames it, opens it to anyone or closes it again, makes, renews and revokes share links (sent through the share sheet), lists its runs with **Undo run**, and deletes it.

- **Changing it:** **Ask about this** starts a thread with the artifact attached, and any thread can update an artifact by name. **Edit** lets you point at an element and say what to change, and the agent gets its screenshot, text and markup. **Versions** shows each version's phone and desktop screenshots with what changed, and **Restore** brings one back as the newest.
- **Errors:** a script error on any device reaches the host with the version and the steps before it. **Fix this** on the artifact starts a thread where the agent reproduces it and shows a fix.
- **Checks that stay:** the checks a version passed run again on every revision, so a change that breaks an existing control is caught before it's shown. When a Ramu update changes the artifact libraries (React, Chart.js, Dagre), each kept page that uses them runs its checks once against them, and one they would break shows **Fix this**.
- **Duplicate** copies an artifact's code (or a doc's Markdown) and capabilities without its records, values or history. **Import an artifact…** under Artifacts does the same with a share link from another host this desktop is connected to. **Pin**, **Rename** and **Delete artifact** are in its menu. Deleting removes its records, photos, runs and share links, and threads keep their cards marked **Artifact deleted**.

## What a page may use

A page declares what it uses and asks once in plain words the first time it opens, item by item. **Artifact settings** shows the same list later, with today's usage, run history and share links. A new version asks again only for what's new. The page never sees a key, a token or another artifact.

- **Records:** named collections kept on the host (up to 10,000 records and 20 MB per artifact), checked against the fields the page declares. **Export records** downloads them as JSON and CSV, and **Import CSV** adds rows. A version that renames or adds fields moves existing records with its declared rules, and its preview fails if records wouldn't fit.
- **AI:** through the providers already signed in on the host, with the model you choose for the artifact (**Fast** is the maintenance model, **Smart** the default model) and a daily request limit. The model sees only what the page sends. Artifact AI shows in **Activity** with the artifact's name, where you can stop it.
  - **Ask:** one call with no tools, for parsing "coffee 35k yesterday", categorizing or reading a receipt photo. It returns text or JSON in the shape the page asked for.
  - **Run:** an artifact agent whose only tools are the artifact's records, functions the page offers, the HTTPS sites it declared, web search when you allow it, and MCP connectors you allow for this artifact one by one. Each MCP call asks you first, unless you tick **Run its read-only tools without asking** for that server in **Artifact settings**, which lets tools the server marks read-only run unasked. Its steps show in the artifact, **Stop** ends it, deleting records waits for your **Allow**, and **Undo run** in the history puts back every record it changed. A page can offer its own runs as toolbar buttons.
  - **Hand off to a thread:** for work that needs code or a new version of the artifact. You confirm the request first.
- **Ask this artifact:** a page with records gets a question box ("how much on food in March?") answered from its records by a read-only artifact agent, with a small chart when there's a breakdown. **Keep as a panel** asks a thread to add that answer to the page.
- **Photos:** a photo you choose is resized on the device and kept with the artifact, with location data removed.
- **Notifications:** a few a day, on the desktop and as a phone push (its text goes through the push service), opening the artifact. **Artifacts** in the phone's alert settings turns them off.
- **A project folder:** a page in a project can read one folder of it, never write.
- **Ramu data:** read-only figures you already see in Ramu, each source allowed on its own: token use by day and provider (the last 30 days), thread titles and states, and pull requests on threads. Threads and pull requests are the artifact's project's when it has one. Never transcripts, files, credentials or settings.
- **Connector data:** read-only queries to a [connector's data source](connectors.md) (such as Grafana, Amplitude or Salesforce) with the credential saved for the connector in **Settings → Work and tools → Connectors**. The page declares which and why, you allow each service once, and **Artifact settings** takes one back. A share link's viewers can't query them.

On the phone, an artifact run that keeps working shows as a Live Activity on iOS. Records you add offline wait on the phone and go in order when the host answers, and any it refuses are listed, not dropped. A question asked offline waits while the artifact stays open.

## Sharing and shipping

- **Share links** (in **Artifact settings**) open the artifact on any device paired with this host, read-only or able to add records, for a household ledger say. Model calls from a link use the artifact's own allowance. Links expire after 30 days unless renewed, and can be revoked. For a doc, **Link that lets them edit** names one person ("Bo"). On a device paired with this host, they edit the text as you would on the phone, their saves merge with yours line by line, and each version says "Edited by Bo".
- **Publish to the web** deploys the artifact's exact tested HTML as a static site on GitHub Pages, in a public repository on your own account, through the GitHub login in Settings. Pressing **Publish** is the approval. The artifact shows its address, and **Update live site** deploys a newer version there. A page with records or AI can't go on the web as it is, so the menu offers **Make it a project** instead.
- **Open to anyone** (in **Artifact settings**) shows the artifact to people without Ramu while this host is on. It gets its own address through the host's Cloudflare (`cloudflared`) or ngrok tool and serves only that artifact, read-only. Only an artifact that uses no records, AI or other host feature can be opened. **Close to everyone** ends it, and open artifacts open again after a restart.
- **3D models** (`.glb` and `.gltf`) open in a viewer that orbits the model under neutral lights and shows its triangle count and size, with a menu of a rigged model's animations. It opens from a `make_model` row's attachment or the files viewer, and on the phone from the row.
- **Make it a project** (artifact menu, on the desktop and the phone) writes the artifact's sources, record fields (`data/schema.json`) and records (`data/seed.json`) to a folder, in one of two places:
  - **Into a project:** a folder inside one of the host's projects (the artifact's own project first), named after the artifact or a path you type such as `src/pricing`. A thread starts in that project to build it, unless you untick **Start a thread there**. The project list stays as it is.
  - **New project:** a new folder named after the artifact (or the name you type), beside your other repositories unless **Change…** opens the host's folder browser to put it elsewhere. The folder joins your projects and a thread starts there to turn it into an app that builds and runs.

  Ramu never writes into a folder that already holds files. It uses the next numbered name (`pricing-2`) instead.

## For agents

Agents read how to make artifacts from `tool_guide`, which returns Ramu's full guide to artifacts, the browser, the computer or test devices when an agent needs it, so threads that never use them stay small. They use `artifact_preview` to test a page (one HTML file or a small project, up to 512 KB) or a doc (`kind: "doc"`, Markdown in `source`, up to 200 KB). Every Mermaid block of a doc must parse, and every heading must have its own anchor (no empty headings, no two with the same name, and every `#link` reaches one). Preview clicks the declared controls in a headless browser, screenshots phone and desktop widths, and reports script errors and failed checks. A revision passes `previous` and a short `changes` sentence. Checks kept with the previous version run again unless dropped on purpose.

- `artifact_show`, from Ramu's chat or any thread, shows and keeps an artifact: a checked preview's `previewId`, or the page's `html`, a doc's `markdown` or the `path` of an `.html` or `.md` file in the thread's folder, with a `title` and one emoji `icon`. It refuses one whose checks fail. `artifact: "<id>"` with `changes` adds a version to an existing artifact, and `project` names the project for one made in Ramu's chat.
- `artifact_publish` shows a checked preview in its thread only, kept as an artifact with `artifact: true`.
- `artifact_list` and `artifact_get` find an artifact and read its kind, sources, capabilities and last error. `artifact_records` queries, adds or updates its records, `artifact_run` starts one of its runs, and `artifact_published` records where it's live. `artifact_read` and `artifact_versions` read a thread's own artifacts.
- Capabilities are declared in `ramu.json` or a `<meta name="ramu-capabilities">` tag and used through `window.ramuContent`: `records`, `ai.ask`, `ai.run`, `ai.tool`, `ai.image`, `pickImage`, `files`, `notify`, `folder`, `ramu`, `services` and `startThread`. `ai.image(prompt)` returns a picture as a data URL, made by a signed-in provider with image generation through the same routing threads use ([Abilities](working-with-agents.md#abilities)), and counts against the artifact's daily AI budget. The AI grant is the approval, and only the prompt is sent. Preview answers these from an in-frame fake so checks can exercise them.
- Pinned libraries, all offline: React 19.3.0, Chart.js 4.6.1, Dagre 2.0.4, three.js 0.186.1 with its GLTFLoader, OrbitControls and SkeletonUtils.
- **Games and 3D:** models, textures and sounds (`glb`, `gltf`, `bin`, `ktx2`, `png`, `jpg`, `webp`, `mp3`, `ogg`, `wav`) are assets. A file names the attachment `make_model`, `generate_image`, `make_music` or `make_sound` made. Assets are kept with the version outside the 512 KB source limit, up to 25 MB each and 50 MB together. Code reaches one with `import fox from './models/fox.glb'` or `ramuAsset('models/fox.glb')` (a URL), and an `<img>` or `<audio>` naming it works as written. A revision keeps an asset by naming its path with no content. Preview runs WebGL in software, and a 3D canvas that stays one color after the page loads fails it, as clipped text does. A clicked artifact gets the keyboard, and its frame allows fullscreen and gamepads. The guide asks for on-screen touch controls whenever a game uses keys. **Publish to the web** and **Make it a project** carry the assets.
- `<link rel="stylesheet" href="ramu:kit">` adds app-styled cards, buttons, badges, tables and tabs, and `<svg data-icon="name">` inserts a [Lucide](https://lucide.dev) icon. Both work offline.
- Theme variables (`--background`, `--foreground`, `--primary`, `--surface`, `--border`, `--chart-1` to `--chart-6` and more) follow the app's colors and light or dark mode.
- `window.ramuContent.setState()` and `onRestore()` keep custom state between views. On a kept artifact, that state is shared through the host.
