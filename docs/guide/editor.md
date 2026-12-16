# Editor

Ramu's editor is Monaco: syntax highlighting, find and replace, multiple cursors, folding and diffs. It has no language server or inline AI completion.

- **The panel beside a thread** has **Files** (the Explorer, with **Search in files** above the tree) and **Changes** (Source Control, with branches, commits and stashes folded under **Git**), then your open tabs. **Changes** in the toolbar is the way in: it shows what is uncommitted, and offers **This thread** and **Branch** when there is a review or an upstream. The terminal opens under the thread and the panel.
- **Preview tabs:** a single click opens a tab the next click replaces. Double-click or edit to keep it.
- **Saving** checks for changes on disk first.
- **Markdown** opens in a rich editor. **Source** shows it in Monaco and **Preview** read-only.
- **Mermaid diagrams** draw in place in replies, Markdown previews and `.mmd` or `.mermaid` files. **Expand diagram** opens one full size to zoom and pan.
- **Files outside the project**, such as a report an agent wrote to `/tmp`, open and save from a path in a reply. The Explorer then shows **Outside the project**, read-only.
- **Drag and drop:** drop files onto an Explorer folder to copy them in (on this computer or a remote host), or onto the message box to add them as context (up to 20). Within a project a drag moves; hold Option (Alt on Linux) to copy.
- **Copy and paste** in the Explorer works across folders, projects and hosts, and with your file manager. A cut between hosts copies and keeps the originals.
- **Between hosts**, copies never overwrite (`name copy.txt`), skip `.git` folders, show progress with **Cancel**, and carry up to 50,000 items and 20 GB.
- **Download to this computer** (right-click on a remote host) saves items to your Downloads folder.
- **Diffs** show inline or split. Beside that choice, **Hide whitespace changes** and **Collapse unchanged lines** apply to every diff on this device, and ⌘F finds text within the diff.
- **Crisper text** (Settings → Appearance) turns on grayscale font smoothing on macOS.
