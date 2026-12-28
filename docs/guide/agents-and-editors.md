# Ramu from scripts, agents and editors

Three commands let something other than the Ramu app drive a thread on this computer:

| Command          | For                                                                          |
| ---------------- | ---------------------------------------------------------------------------- |
| `ramu -p "…"`    | A script or a shell: one turn, the answer on stdout                          |
| `ramu mcp serve` | Another agent, over the [Model Context Protocol](https://modelcontextprotocol.io) |
| `ramu acp`       | An editor, over the [Agent Client Protocol](https://agentclientprotocol.com) |

Each starts the Ramu service when it is not running. The threads are ordinary Ramu threads, labelled as started from a terminal: you can open, answer and stop them in the app.

## Print mode

```bash
ramu -p "Why does the date test fail?"
git diff | ramu -p "Review this change"
ramu -p --provider codex --model gpt-5.5 --effort high "Fix the date test" --access auto
ramu -p -c "Now add a test for it"
ramu -p -r <thread id> "And update the changelog"
```

The repository is the one that holds the current folder; name another with `--repository` or `--cwd`. The thread works in that folder, unless another thread is working there or you pass `--checkout worktree`.

| Option                           | Meaning                                                              |
| -------------------------------- | -------------------------------------------------------------------- |
| `--provider`, `--model`, `--effort` | Which agent and model; the default is this host's default model |
| `--access edits\|auto\|full`     | `edits` unless you say otherwise                                     |
| `--checkout current\|worktree`   | Where a new thread works                                             |
| `-c`, `--continue`               | Continue the thread last started from a terminal in this repository     |
| `-r`, `--resume <id>`            | Continue this thread                                                 |
| `--output-format`                | `text`, `json` or `stream-json`, with the field names `claude -p` uses |
| `--include-partial-messages`     | With `stream-json`, also print text as it arrives                    |
| `--title`, `--as`                | The new thread's title and who started it                            |

`session_id` in JSON output is the thread ID that `--resume` takes.

Nobody is there to approve anything, so what the access level does not allow is refused and listed in `permission_denials`. A thread with Full access is continued only with `--access full`.

| Exit code | Meaning                                                  |
| --------- | -------------------------------------------------------- |
| 0         | Finished                                                 |
| 1         | Failed, or the command was wrong                         |
| 3         | The thread waits on a question only you can answer       |
| 130       | Interrupted; Ctrl+C stops the thread                     |

## MCP server

`ramu mcp serve` offers `list_repositories`, `list_models`, `start_thread`, `send_message` and `get_thread` over stdio.

```bash
claude mcp add ramu -- ramu mcp serve
```

Or, in a client that reads a JSON configuration, such as Gemini CLI's `settings.json`:

```json
{ "mcpServers": { "ramu": { "command": "ramu", "args": ["mcp", "serve"] } } }
```

For Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.ramu]
command = "ramu"
args = ["mcp", "serve"]
```

A thread can take many minutes, longer than clients let a tool call run. So `start_thread` and `send_message` return without waiting for the answer, and `get_thread` reads it, waiting up to 45 seconds when asked (`waitSeconds`).

`--access` is the most the server's threads get, `edits` by default; the calling agent cannot go above it. An approval or a question a thread raises is yours to answer in Ramu. `--provider`, `--model`, `--effort` and `--repository` set the defaults.

## Agent Client Protocol

`ramu acp` runs a Ramu thread as the agent of an editor that speaks ACP. In Zed's `settings.json`:

```json
{
  "agent_servers": {
    "Ramu": { "type": "custom", "command": "ramu", "args": ["acp"] }
  }
}
```

It streams replies and tool calls, asks for approval in the editor, stops the thread when you cancel, and reopens earlier sessions. `--access`, `--provider`, `--model`, `--effort` and `--repository` choose how its threads run.

A thread's question arrives as a message, and your next message is the answer. Secrets and forms from tool servers are answered in Ramu. MCP servers the editor passes are not used: a thread has the servers set up in Ramu.

## Limits for agents

A call made by an agent that is itself running in Ramu counts as one thread starting another:

- Threads stop four deep, so agents cannot keep starting Ramu from Ramu.
- It gets no more access than the agent has, and it cannot approve what its thread asks.
- It can message only threads started below its own.

These hold agents to their limits; they are not a security boundary. See [Security model](../security-model.md).
