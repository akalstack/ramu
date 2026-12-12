# Getting started

A new host opens **Getting started**: three steps that take you from a fresh install to an agent working in your code in about five minutes. The step list at the top shows each step as done, skipped, next or later, and how long each finished step took.

1. **Connect a provider.** Ramu finds the agent CLIs installed on the host (Claude Code, Codex, OpenCode, Cursor, Antigravity). One already signed in shows **Signed in** and counts as connected with no click. The others offer **Sign in** or **Setup instructions**. Pick the **Default agent** for new threads here; each starts on its recommended model. **Restore your settings?** brings settings from a backup or another host instead.
2. **Add projects.** Git repositories you worked in lately are listed newest first, each with **Add**. Ramu looks in your home folder and the usual code folders (`~/Projects`, `~/code`, `~/Developer`, `~/src`, `~/dev`, `~/repos`, `~/git`, `~/GitHub`, `~/work`) a few levels down, and at the folders VS Code, Cursor, Windsurf and VSCodium opened lately. **Add folder…** opens the folder picker and **Clone…** clones from GitHub or a Git address.
3. **Start your first thread.** Choose a project and send the prefilled first message, which asks the agent to explain the repository. It only reads the code, so it is safe to try. You can change the message first.

Every step has **Skip this step**, and **Skip setup** closes the steps. The last screen shows the total time, turns on **Keep working while I'm away** (start at login, stay awake on power) unless you switch it off, and offers **Pair your phone**.

Once finished or skipped, the steps don't open on their own again, and a host that already has projects never opens them. Open them any time from **Help › Getting started** (desktop menu or command palette) or **More › Getting started** on the phone. Steps already done stay done.

## On the phone

While a paired host's setup is unfinished, the **Threads** tab shows a **Getting started** card with how many steps are done. It opens the same three steps: signed-in agents (or **Sign in to an agent**), recent repositories with **Add** and **Add folder or clone…**, and the prefilled first thread. The host keeps one record, so a step done on the phone shows done on the computer too.

## Step times

The host keeps when setup began and when each step was done or skipped in its own database. Each step's time runs from the previous step's to its own, and a step the host already satisfied, such as an agent signed in before Ramu was installed, takes no time. Nothing is sent anywhere.
